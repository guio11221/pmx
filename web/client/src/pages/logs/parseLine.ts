/** Entende os formatos comuns de log, para a página mostrar o que importa em cada linha. */

export type Level = "error" | "warn" | "info" | "debug";

export interface HttpCall {
  method: string;
  path: string;
  status?: number;
  ms?: number;
}

export interface ParsedLine {
  level: Level;
  /** Horário escrito pelo próprio app. */
  at?: number;
  /** Quem escreveu, dentro do app: a classe no NestJS, o logger no Python. */
  context?: string;
  /** O texto sem o que já foi separado nos outros campos. */
  message: string;
  http?: HttpCall;
  fields: Array<[string, string]>;
  /** Quantos caracteres do começo só repetem o horário, que já aparece ao lado. */
  cut?: number;
}

const LEVELS: Record<string, Level> = {
  fatal: "error", critical: "error", crit: "error", error: "error", err: "error", fail: "error", severe: "error",
  warning: "warn", warn: "warn", wrn: "warn",
  info: "info", inf: "info", log: "info", notice: "info", http: "info", information: "info",
  debug: "debug", dbug: "debug", dbg: "debug", verbose: "debug", trace: "debug", trce: "debug", silly: "debug",
};
const LEVEL_WORDS = Object.keys(LEVELS).sort((a, b) => b.length - a.length).join("|");

const NEST = /^\[Nest\]\s+\d+\s+-\s+(\d{1,2}\/\d{1,2}\/\d{4}, \d{1,2}:\d{2}:\d{2}(?:\s[AP]M)?)\s+(\w+)\s+(?:\[([^\]]+)\]\s*)?(.*)$/;
const NEST_ELAPSED = /\s\+\d+ms$/;
const ISO_TIME = /^\[?(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2}:\d{2})(?:[.,](\d{1,9}))?\s?(Z|[+-]\d{2}:?\d{2})?\]?[\s:|-]*/;
const PYTHON_NAME = new RegExp(`^([\\w.]+)\\s+-\\s+(?=(?:${LEVEL_WORDS.toUpperCase()})\\b)`);
/** Entre colchetes, em maiúsculas ou como "info:". Uma frase que começa com "Log" não é um nível. */
const LEVEL_TAG = new RegExp(`^(?:\\[(${LEVEL_WORDS})\\]|(${LEVEL_WORDS.toUpperCase()})\\b|(${LEVEL_WORDS})(?=:))[\\s:|-]*`);
const BRACKET_LEVEL = new RegExp(`^\\[(${LEVEL_WORDS})\\][\\s:|-]*`, "i");
const NPM = /^npm (notice|info|warn|error|ERR!|WARN)\b/;
const NODE_WARNING = /^\(node:\d+\)|^\(Use `node --trace/;
const ERROR_NAME = /^(?:Uncaught |Unhandled )?[\w$.]*(?:Error|Exception)\b|^Traceback \(/;
const HTTP = /\b(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)\s+(https?:\/\/\S+|\/[^\s"]*)(?:\s+HTTP\/[\d.]+)?"?(?:\s+([1-5]\d{2})\b)?/;
const DURATION = /(?:^|\s)(\d+(?:[.,]\d+)?)\s?(ms|s)\b/;
const DURATION_FIELD = /^(dura|elapsed|responsetime|latenc|tempo)/i;
const FIELD_START = /(?:^|\s)([A-Za-z_][\w.-]*)=/g;
const JSON_NAMES = { level: ["level", "severity", "lvl"], time: ["time", "timestamp", "ts", "@timestamp"], message: ["msg", "message"], context: ["context", "logger", "name", "module"] };
/** Um horário mais adiante que isso é de outro fuso, e não serve para ordenar. */
const FUTURE_MS = 2 * 60_000;

export function parseLine(text: string, source: "out" | "error", now = Date.now()): ParsedLine {
  const parsed = parseJson(text) ?? parseNest(text) ?? parseGeneric(text, source);
  if (parsed.at !== undefined && !(parsed.at <= now + FUTURE_MS)) parsed.at = undefined;
  const status = parsed.http?.status ?? 0;
  if (status >= 500) parsed.level = "error";
  else if (status >= 400 && parsed.level !== "error") parsed.level = "warn";
  return parsed;
}

function parseNest(text: string): ParsedLine | undefined {
  const match = NEST.exec(text);
  if (!match) return undefined;
  const [, time, level, context, rest] = match;
  // Um "LOG" em cada linha não diz nada. Os outros níveis ficam.
  const start = text.indexOf(level!, text.indexOf(time!) + time!.length);
  const cut = level === "LOG" ? text.length - text.slice(start + level.length).trimStart().length : start;
  return { ...withDetails(rest!.replace(NEST_ELAPSED, ""), { level: LEVELS[level!.toLowerCase()] ?? "info", at: localTime(time!), context }), cut };
}

/** O NestJS escreve no formato do computador: dia/mês ou, com AM e PM, mês/dia. */
function localTime(text: string): number {
  const [a = 0, b = 0, year = 0, hour = 0, minute = 0, second = 0] = text.match(/\d+/g)!.map(Number);
  const half = /[AP]M/.exec(text)?.[0];
  if (!half) return new Date(year, b - 1, a, hour, minute, second).getTime();
  return new Date(year, a - 1, b, (hour % 12) + (half === "PM" ? 12 : 0), minute, second).getTime();
}

function parseJson(text: string): ParsedLine | undefined {
  if (!text.startsWith("{") || !text.endsWith("}")) return undefined;
  let data: Record<string, unknown>;
  try {
    data = JSON.parse(text) as Record<string, unknown>;
  } catch {
    return undefined;
  }
  const take = (names: string[]): unknown => {
    const name = names.find((n) => data[n] !== undefined);
    if (!name) return undefined;
    const value = data[name];
    delete data[name];
    return value;
  };
  const level = take(JSON_NAMES.level);
  const time = take(JSON_NAMES.time);
  const message = take(JSON_NAMES.message);
  if (level === undefined && message === undefined) return undefined; // Um JSON qualquer, e não um log.
  const context = take(JSON_NAMES.context);
  const http = jsonHttp(data);
  const at = typeof time === "number" ? (time < 1e11 ? time * 1000 : time) : typeof time === "string" ? Date.parse(time) : undefined;
  const found = withDetails(show(message ?? ""), {
    level: typeof level === "number" ? (level >= 50 ? "error" : level >= 40 ? "warn" : level >= 30 ? "info" : "debug") : (LEVELS[String(level).toLowerCase()] ?? "info"),
    at: Number.isFinite(at) ? at : undefined,
    context: context === undefined ? undefined : show(context),
  });
  return { ...found, http: http ?? found.http, fields: [...found.fields, ...Object.entries(data).map(([k, v]): [string, string] => [k, show(v)])] };
}

/** O que o pino-http e parecidos gravam. */
function jsonHttp(data: Record<string, unknown>): HttpCall | undefined {
  const req = (data.req ?? data.request ?? data) as Record<string, unknown>;
  const res = (data.res ?? data.response ?? data) as Record<string, unknown>;
  if (typeof req?.method !== "string" || typeof (req.url ?? req.path) !== "string") return undefined;
  const status = Number(res?.statusCode ?? res?.status);
  const ms = Number(data.responseTime ?? data.duration ?? data.durationMs);
  return { method: req.method.toUpperCase(), path: String(req.url ?? req.path), status: status || undefined, ms: Number.isFinite(ms) ? ms : undefined };
}

const show = (value: unknown): string => (typeof value === "string" ? value : (JSON.stringify(value) ?? ""));

function parseGeneric(text: string, source: "out" | "error"): ParsedLine {
  let rest = text;
  let at: number | undefined;
  const time = ISO_TIME.exec(rest);
  if (time) {
    const [all, day, clock, fraction = "0", zone = ""] = time;
    at = Date.parse(`${day}T${clock}.${fraction.slice(0, 3).padEnd(3, "0")}${zone}`);
    rest = rest.slice(all.length);
  }
  const name = PYTHON_NAME.exec(rest);
  if (name) rest = rest.slice(name[0].length);
  const tag = LEVEL_TAG.exec(rest) ?? BRACKET_LEVEL.exec(rest);
  if (tag) rest = rest.slice(tag[0].length);
  const word = tag?.slice(1).find(Boolean)?.toLowerCase();
  return { ...withDetails(rest, { level: word ? LEVELS[word]! : guessLevel(rest, source), at: Number.isFinite(at) ? at : undefined, context: name?.[1] }), cut: time?.[0].length };
}

/** Sem um nível escrito, vale o lugar de onde veio. O npm e o Node usam a saída de erros para avisos comuns. */
function guessLevel(text: string, source: "out" | "error"): Level {
  const npm = NPM.exec(text)?.[1]?.toLowerCase();
  if (npm) return npm === "warn" ? "warn" : npm.startsWith("err") ? "error" : "debug";
  if (NODE_WARNING.test(text)) return "warn";
  return source === "error" || ERROR_NAME.test(text) ? "error" : "info";
}

function withDetails(message: string, base: Pick<ParsedLine, "level" | "at" | "context">): ParsedLine {
  const fields = readFields(message);
  const call = HTTP.exec(message);
  if (!call) return { ...base, message, fields };
  const after = message.slice(call.index + call[0].length);
  const time = DURATION.exec(after);
  const field = fields.find(([name, value]) => DURATION_FIELD.test(name) && /^\d/.test(value));
  const value = time ? time[1]! : field?.[1];
  const amount = value === undefined ? undefined : parseFloat(value.replace(",", ".")) * ((time ? time[2] : /\ds$/.exec(value) && "s") === "s" ? 1000 : 1);
  return { ...base, message, fields, http: { method: call[1]!, path: call[2]!, status: call[3] ? Number(call[3]) : undefined, ms: amount } };
}

/** "porta=3001 usuario=Ana Maria": um valor vai até o próximo nome. */
function readFields(text: string): Array<[string, string]> {
  const starts = [...text.matchAll(FIELD_START)];
  return starts.map((start, i) => [start[1]!, text.slice(start.index + start[0].length, starts[i + 1]?.index).trim()]);
}

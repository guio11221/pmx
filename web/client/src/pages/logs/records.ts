import type { LogEntry } from "@/live/useLive.ts";
import { parseLine, type Level, type ParsedLine } from "./parseLine.ts";

/** Uma linha do log com tudo o que pertence a ela, como a pilha de um erro. */
export interface LogRecord extends ParsedLine {
  id: string;
  machineId: string;
  key: string;
  /** As linhas que continuam a primeira. */
  more: string[];
  /** O texto inteiro, como o app escreveu. */
  raw: string;
  /** O que torna duas linhas "iguais": a rota ou a mensagem, sem os números. */
  signature: string;
  /** Um aviso do PMX, e não algo que o app escreveu. */
  event?: boolean;
  /** As linhas iguais e seguidas que esta representa, contando com ela. Só com as repetidas juntas. */
  group?: { ids: string[]; since?: number };
  /** Onde fica na ordem. Uma linha sem horário acompanha a anterior do mesmo arquivo. */
  order: number;
}

const CONTINUES = /^\s+\S|^(?:Caused by\b|[}\])]+[,;]?\s*$)/;
const TRACEBACK = "Traceback (most recent call last):";
/** Um horário escrito pelo app que difere mais que isso da chegada é de outro fuso. */
const CLOCK_DRIFT_MS = 5 * 60_000;
const SIGNATURE_LENGTH = 160;

const cache = new WeakMap<LogEntry, ParsedLine>();

/** Junta as linhas em registros e os põe em ordem de horário, mesmo vindos de arquivos separados. */
export function buildRecords(log: LogEntry[], events: LogRecord[] = []): LogRecord[] {
  const records: LogRecord[] = [];
  const last = new Map<string, LogRecord>();
  for (const entry of log) {
    if (!entry.text.trim()) continue;
    const file = `${entry.machineId} ${entry.key} ${entry.source}`;
    const previous = last.get(file);
    const traceback = previous?.message === TRACEBACK;
    if (previous && (traceback || CONTINUES.test(entry.text))) {
      previous.more.push(entry.text);
      previous.raw += `\n${entry.text}`;
      // No Python, o que houve só aparece no fim da pilha.
      if (traceback && !/^\s/.test(entry.text)) Object.assign(previous, { message: entry.text, signature: signatureOf({ message: entry.text }) });
      continue;
    }
    let parsed = cache.get(entry);
    if (!parsed) cache.set(entry, (parsed = parseLine(entry.text, entry.source)));
    const own = parsed.at !== undefined && !(entry.at && Math.abs(entry.at - parsed.at) > CLOCK_DRIFT_MS) ? parsed.at : undefined;
    const at = own ?? entry.at;
    const record: LogRecord = {
      ...parsed, at, cut: own === undefined ? undefined : parsed.cut, id: String(entry.id), machineId: entry.machineId, key: entry.key, more: [], raw: entry.text,
      signature: signatureOf(parsed), order: at ?? previous?.order ?? 0,
    };
    records.push(record);
    last.set(file, record);
  }
  // Um evento mais velho que o log que está aqui não ajuda a entendê-lo.
  const first = records.reduce((min, r) => (r.at !== undefined && r.at < min ? r.at : min), Infinity);
  // Muitos apps só escrevem os segundos. Dentro do mesmo segundo vale a ordem de chegada.
  const second = (r: LogRecord) => Math.floor(r.order / 1000);
  return [...records, ...events.filter((e) => e.order >= first)].sort((a, b) => second(a) - second(b));
}

/** "/pedidos/8841?x=1" e "/pedidos/97" são a mesma rota. */
export function routeOf(path: string): string {
  return path.replace(/^https?:\/\/[^/]+/, "").replace(/[?#].*$/, "").split("/")
    .map((part) => (/^\d+$|^[0-9a-f]{8}-[0-9a-f-]{27}$|^[0-9a-f]{24,}$/i.test(part) ? ":id" : part)).join("/") || "/";
}

function signatureOf({ http, message }: Pick<ParsedLine, "http" | "message">): string {
  return http ? `${http.method} ${routeOf(http.path)}` : message.replace(/\d+/g, "#").slice(0, SIGNATURE_LENGTH);
}

export const LEVEL_FILTERS = { all: ["error", "warn", "info", "debug"], warn: ["error", "warn"], error: ["error"] } satisfies Record<string, Level[]>;
export type LevelFilter = keyof typeof LEVEL_FILTERS;

export interface Bucket {
  from: number;
  to: number;
  error: number;
  warn: number;
  other: number;
}

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const STEPS = [SECOND, 5 * SECOND, 15 * SECOND, 30 * SECOND, MINUTE, 5 * MINUTE, 15 * MINUTE, 30 * MINUTE, HOUR, 3 * HOUR, 12 * HOUR, 24 * HOUR];
const MAX_BUCKETS = 72;

/** Quantas linhas houve em cada trecho do tempo. */
export function timeline(records: LogRecord[]): Bucket[] {
  const timed = records.filter((r) => r.at !== undefined);
  if (timed.length < 2) return [];
  const [first, last] = timed.reduce(([a, b], { at }) => [Math.min(a, at!), Math.max(b, at!)], [Infinity, -Infinity]);
  const step = STEPS.find((s) => (last - first) / s < MAX_BUCKETS - 1) ?? Math.ceil((last - first) / (MAX_BUCKETS - 1) / HOUR) * HOUR;
  const start = Math.floor(first / step) * step;
  const buckets = Array.from({ length: Math.floor((last - start) / step) + 1 }, (_, i): Bucket => ({ from: start + i * step, to: start + (i + 1) * step, error: 0, warn: 0, other: 0 }));
  for (const { at, level } of timed) buckets[Math.floor((at! - start) / step)]![level === "error" || level === "warn" ? level : "other"]++;
  return buckets;
}

export interface RouteStats {
  signature: string;
  calls: number;
  failures: number;
  refused: number;
  average?: number;
  /** 95 de cada 100 chamadas levaram no máximo isto. */
  p95?: number;
}

export function routes(records: LogRecord[]): RouteStats[] {
  const groups = Map.groupBy(records.filter((r) => r.http && (r.http.status !== undefined || r.http.ms !== undefined)), (r) => r.signature);
  return [...groups].map(([signature, calls]) => {
    const times = calls.flatMap((c) => c.http!.ms ?? []).sort((a, b) => a - b);
    const status = calls.map((c) => c.http!.status ?? 0);
    return {
      signature,
      calls: calls.length,
      failures: status.filter((s) => s >= 500).length,
      refused: status.filter((s) => s >= 400 && s < 500).length,
      average: times.length ? times.reduce((a, b) => a + b, 0) / times.length : undefined,
      p95: times.length ? times[Math.ceil(times.length * 0.95) - 1] : undefined,
    };
  });
}

/** Junta as linhas iguais e seguidas em uma só, que mostra a última e quantas foram. */
export function joinRepeated(records: LogRecord[]): LogRecord[] {
  const joined: LogRecord[] = [];
  for (const record of records) {
    const last = joined.at(-1);
    const same = last && !record.event && !last.event && !record.more.length && !last.more.length && last.signature === record.signature && last.level === record.level
      && last.key === record.key && last.machineId === record.machineId && statusClass(last) === statusClass(record);
    if (!same) joined.push(record);
    // O id é o da primeira, para o que já está na tela não ser trocado a cada linha nova.
    else {
      const group = last.group ?? { ids: [last.id], since: last.at };
      group.ids.push(record.id);
      joined[joined.length - 1] = { ...record, id: last.id, group };
    }
  }
  return joined;
}

const statusClass = ({ http }: LogRecord) => http?.status && Math.floor(http.status / 100);

export interface Pattern {
  /** Um para cada mensagem de cada app. */
  id: string;
  signature: string;
  level: Level;
  machineId: string;
  key: string;
  count: number;
  last?: number;
  /** A mais recente. */
  sample: string;
}

/** As mensagens que mais aparecem. As que só mudam nos números contam como uma. */
export function patterns(records: LogRecord[]): Pattern[] {
  const found = new Map<string, Pattern>();
  for (const { signature, level, machineId, key, at, message, event } of records) {
    if (event) continue;
    const id = `${machineId} ${key} ${level} ${signature}`;
    const old = found.get(id);
    if (!old) found.set(id, { id, signature, level, machineId, key, count: 1, last: at, sample: message });
    else {
      old.count++;
      old.last = at ?? old.last;
      old.sample = message;
    }
  }
  return [...found.values()].sort((a, b) => b.count - a.count);
}

export interface Beat {
  total: number;
  error: number;
}

/** Quantas linhas chegaram em cada um dos últimos segundos, do mais antigo para o atual. */
export function pulse(records: LogRecord[], seconds: number, now = Date.now()): Beat[] {
  const beats = Array.from({ length: seconds }, (): Beat => ({ total: 0, error: 0 }));
  const newest = Math.floor(now / SECOND);
  for (let i = records.length - 1; i >= 0; i--) {
    const { order, at, level, event } = records[i]!;
    // Estão em ordem, então daqui para trás só há mais antigas.
    if (Math.floor(order / SECOND) <= newest - seconds) break;
    const beat = at === undefined || event ? undefined : beats[seconds - 1 - Math.max(0, newest - Math.floor(at / SECOND))];
    if (!beat) continue;
    beat.total++;
    if (level === "error") beat.error++;
  }
  return beats;
}

/** Quantas linhas, e quantos erros, chegaram depois das que estão paradas na tela. */
export function newsSince(frozen: LogRecord[], live: LogRecord[]): { lines: number; errors: number } {
  const last = frozen.reduce((max, r) => (r.event ? max : Math.max(max, Number(r.id))), -1);
  const news = live.filter((r) => !r.event && Number(r.id) > last);
  return { lines: news.length, errors: news.filter((r) => r.level === "error").length };
}

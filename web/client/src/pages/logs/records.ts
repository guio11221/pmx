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

const plain = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

const readTerms = (query: string) => [...query.matchAll(/(-?)(?:"([^"]+)"?|(\S+))/g)].map((m) => ({ not: m[1] === "-", text: m[2] ?? m[3]! }));

/** O que destacar no texto: tudo o que foi buscado, menos o que foi excluído. */
export const termsOf = (query: string): string[] => readTerms(query).filter((t) => !t.not).map((t) => t.text);

/** Todas as palavras precisam aparecer. Com um "-" na frente, não podem. Aspas juntam palavras. */
export function matcher(query: string): (record: LogRecord) => boolean {
  const terms = readTerms(plain(query));
  if (!terms.length) return () => true;
  return (record) => {
    const text = plain(`${record.raw} ${record.key}`);
    return terms.every((t) => text.includes(t.text) !== t.not);
  };
}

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

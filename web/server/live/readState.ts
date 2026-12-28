import type { LinkApp, LinkIssue, LinkLogLine, LinkSystem } from "../../../src/shared/link.ts";
import type { AppEvent } from "../../../src/shared/protocol.ts";

/**
 * Confere o que vem de uma máquina antes de guardar e repassar. Quem tem um token pode enviar
 * qualquer coisa, e isso não pode quebrar a página nem encher o banco.
 */

const STATUSES = ["online", "restarting", "stopped", "finished", "errored"] as const;
const HEALTH = ["starting", "healthy", "unhealthy"] as const;
const EVENT_TYPES = ["started", "resumed", "stopped", "finished", "crashed", "gave-up", "failed", "unhealthy", "healthy"] as const;
const MAX_APPS = 500;
const MAX_ITEMS = 1000;
const MAX_TEXT = 2000;
const MAX_LOG_TEXT = 20_000;

type Fields = Record<string, unknown>;

export function readApps(value: unknown): LinkApp[] {
  const seen = new Set<string>();
  return list(value, MAX_APPS).flatMap((app) => {
    const key = readKey(app.key);
    const status = oneOf(STATUSES, app.status);
    if (!key || !status || seen.has(key)) return [];
    seen.add(key);
    return [{
      id: number(app.id),
      key,
      status,
      ports: (Array.isArray(app.ports) ? app.ports : []).slice(0, 50).map(number),
      cpuPercent: number(app.cpuPercent),
      memoryBytes: number(app.memoryBytes),
      startedAt: optional(app.startedAt, number),
      restarts: number(app.restarts),
      health: oneOf(HEALTH, app.health),
      error: optional(app.error, text),
      command: optional(app.command, text),
      cwd: optional(app.cwd, text),
      maxMemoryBytes: optional(app.maxMemoryBytes, number),
      peakMemoryBytes: number(app.peakMemoryBytes),
      processes: list(app.processes, MAX_ITEMS).map((p) => ({ pid: number(p.pid), name: text(p.name), memoryBytes: number(p.memoryBytes) })),
      samples: list(app.samples, MAX_ITEMS).map((s) => ({ at: number(s.at), cpuPercent: number(s.cpuPercent), memoryBytes: number(s.memoryBytes) })),
    }];
  });
}

export function readEvents(value: unknown): AppEvent[] {
  return list(value, MAX_ITEMS).flatMap((event) => {
    const app = readKey(event.app);
    const type = oneOf(EVENT_TYPES, event.type);
    const at = number(event.at);
    // O banco só aceita datas até certo ponto, e um relógio maluco não pode parar a gravação.
    return app && type && at > 0 && at < 4e12 ? [{ app, type, at, detail: optional(event.detail, text) }] : [];
  });
}

export function readSystem(value: unknown): LinkSystem | undefined {
  const [system] = list([value], 1);
  return system && {
    cpuPercent: number(system.cpuPercent),
    memoryBytes: number(system.memoryBytes),
    totalMemoryBytes: number(system.totalMemoryBytes),
    cores: number(system.cores),
    cpuModel: text(system.cpuModel),
    os: text(system.os),
    node: text(system.node),
    uptimeMs: number(system.uptimeMs),
  };
}

export function readIssues(value: unknown): LinkIssue[] {
  return list(value, 100).flatMap((issue) => {
    const app = readKey(issue.app);
    const title = text(issue.title).slice(0, 500).trim();
    if (!app || !title) return [];
    return [{
      app,
      title,
      count: Math.min(1e6, Math.max(1, Math.round(number(issue.count)))),
      source: optional(issue.source, text),
      stack: clean(issue.stack, MAX_LOG_TEXT),
      before: (Array.isArray(issue.before) ? issue.before : []).slice(-20).map(text),
    }];
  });
}

export function readLogLines(value: unknown): LinkLogLine[] {
  return list(value, 5000).map((line) => ({ source: line.source === "error" ? "error" : "out", text: clean(line.text, MAX_LOG_TEXT) }));
}

export function readKey(value: unknown): string | undefined {
  return typeof value === "string" && /^[a-z0-9_-]{1,200}\/[a-z0-9_-]{1,200}$/.test(value) ? value : undefined;
}

export function text(value: unknown): string {
  return clean(value, MAX_TEXT);
}

/** O Postgres não aceita o caractere nulo. */
function clean(value: unknown, max: number): string {
  return typeof value === "string" ? value.replaceAll("\0", "").slice(0, max) : "";
}

export function number(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) ? Math.min(Math.max(0, value), Number.MAX_SAFE_INTEGER) : 0;
}

function optional<T>(value: unknown, read: (value: unknown) => T): T | undefined {
  return value === undefined || value === null ? undefined : read(value);
}

function oneOf<T extends string>(options: readonly T[], value: unknown): T | undefined {
  return options.find((option) => option === value);
}

function list(value: unknown, max: number): Fields[] {
  return Array.isArray(value) ? value.slice(-max).filter((item): item is Fields => typeof item === "object" && item !== null) : [];
}

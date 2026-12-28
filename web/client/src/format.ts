import type { AppEvent } from "../../../src/shared/protocol.ts";
import type { LinkApp } from "../../../src/shared/link.ts";

export function duration(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  const minutes = Math.floor(seconds / 60);
  const hours = Math.floor(minutes / 60);
  const days = Math.floor(hours / 24);
  if (days) return `${days}d ${hours % 24}h`;
  if (hours) return `${hours}h ${minutes % 60}m`;
  return minutes ? `${minutes}m` : `${seconds}s`;
}

export const megabytes = (bytes: number): string => `${Math.round(bytes / 1024 / 1024).toLocaleString("pt-BR")} MB`;
export const percent = (value: number): string => `${value.toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`;
export const clock = (at: number): string => new Date(at).toLocaleTimeString("pt-BR");
export const dateTime = (at: number): string => new Date(at).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "medium" });

export function splitKey(key: string): { project: string; name: string } {
  const [project = "", name = ""] = key.split("/");
  return { project, name };
}

export function isActive(app: LinkApp): boolean {
  return app.status === "online" || app.status === "restarting";
}

export type Kind = "ok" | "wait" | "bad" | "off";

/** `kind` escolhe a cor e a forma, e `label` diz o mesmo em palavras. */
export function statusOf(app: LinkApp): { kind: Kind; label: string } {
  if (app.status === "errored") return { kind: "bad", label: "erro" };
  if (app.status === "restarting") return { kind: "wait", label: "reiniciando" };
  if (app.status === "stopped") return { kind: "off", label: "parado" };
  if (app.status === "finished") return { kind: "off", label: "concluído" };
  if (app.health === "unhealthy") return { kind: "bad", label: "sem resposta" };
  if (app.health === "starting") return { kind: "wait", label: "iniciando" };
  return { kind: "ok", label: "rodando" };
}

export const EVENTS: Record<AppEvent["type"], { label: string; bad?: boolean }> = {
  started: { label: "iniciou" },
  resumed: { label: "retomado" },
  stopped: { label: "parou" },
  finished: { label: "concluiu" },
  crashed: { label: "caiu", bad: true },
  "gave-up": { label: "desistiu", bad: true },
  failed: { label: "falhou", bad: true },
  unhealthy: { label: "travou", bad: true },
  healthy: { label: "respondeu" },
};

export const gigabytes = (bytes: number): string => `${(bytes / 1024 ** 3).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} GB`;
export const count = (value: number): string => value.toLocaleString("pt-BR", { notation: value >= 10_000 ? "compact" : "standard" });
export const ago = (at: number): string => `há ${duration(Date.now() - at)}`;
export const plural = (n: number, one: string, many: string): string => `${count(n)} ${n === 1 ? one : many}`;

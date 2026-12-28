import type { LinkApp } from "@pmx/link.ts";
import type { PanelApp } from "@web/api.ts";
import type { AppEvent } from "@pmx/protocol.ts";

export function isActive(app: LinkApp): boolean {
  return app.status === "online" || app.status === "restarting";
}

export type Kind = "ok" | "wait" | "bad" | "off";

/** `kind` escolhe a cor e a forma, e `label` diz o mesmo em palavras. */
export function statusOf(app: PanelApp): { kind: Kind; label: string } {
  if (app.off) return { kind: "off", label: "desligado" };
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

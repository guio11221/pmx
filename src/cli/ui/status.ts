import { styleText } from "node:util";
import type { AppStatus, EventType, HealthStatus } from "../../shared/protocol.ts";

type Color = "green" | "yellow" | "gray" | "red" | "cyan";
type Styles<K extends string> = Record<K, readonly [label: string, color: Color]>;

const STATUS: Styles<AppStatus> = {
  online: ["rodando", "green"],
  restarting: ["reiniciando", "yellow"],
  stopped: ["parado", "gray"],
  finished: ["concluído", "gray"],
  errored: ["erro", "red"],
};

const ICONS: Record<AppStatus, string> = { online: "●", restarting: "↺", stopped: "○", finished: "○", errored: "×" };

const HEALTH: Styles<HealthStatus> = {
  starting: ["iniciando", "yellow"],
  healthy: ["ok", "green"],
  unhealthy: ["sem resposta", "red"],
};

const EVENT: Styles<EventType> = {
  started: ["iniciou", "cyan"],
  resumed: ["retomado", "cyan"],
  stopped: ["parou", "gray"],
  finished: ["concluiu", "gray"],
  crashed: ["caiu", "yellow"],
  "gave-up": ["desistiu", "red"],
  failed: ["falhou", "red"],
  unhealthy: ["travou", "red"],
  healthy: ["respondeu", "green"],
};

/** Os nomes e as cores de cada situação, iguais em todas as telas. */
export const statusText = (status: AppStatus): string => paint(STATUS[status]);
/** Um símbolo por situação, para não depender só da cor. */
export function statusIcon(status: AppStatus, health?: HealthStatus): string {
  if (status === "online" && health && health !== "healthy") return styleText(HEALTH[health][1], health === "unhealthy" ? "!" : "●");
  return styleText(STATUS[status][1], ICONS[status]);
}
export const healthText = (health?: HealthStatus): string => (health ? paint(HEALTH[health]) : "-");
export const eventText = (type: EventType): string => paint(EVENT[type] ?? [type, "gray"]);

function paint([label, color]: readonly [string, Color]): string {
  return styleText(color, label);
}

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
export const healthText = (health?: HealthStatus): string => (health ? paint(HEALTH[health]) : "-");
export const eventText = (type: EventType): string => paint(EVENT[type] ?? [type, "gray"]);

function paint([label, color]: readonly [string, Color]): string {
  return styleText(color, label);
}

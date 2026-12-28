import type { TargetQuery } from "../config/TargetResolver.ts";
import type { AppConfig } from "../config/types.ts";

/** O contrato entre a CLI e o daemon. Um futuro painel usaria os mesmos tipos. */

/**
 * Aumente quando um pedido mudar de formato. O daemon continua na memória depois de uma
 * atualização, e um antigo interpretaria errado os pedidos da CLI nova.
 */
export const PROTOCOL_VERSION = 6;

export type AppStatus = "online" | "restarting" | "stopped" | "finished" | "errored";

/** "starting": ainda não respondeu desde que iniciou. */
export type HealthStatus = "starting" | "healthy" | "unhealthy";

export type EventType =
  | "started"
  | "resumed"
  | "stopped"
  | "finished"
  | "crashed"
  | "gave-up"
  | "failed"
  | "unhealthy"
  | "healthy";

/** Algo que aconteceu com um app, guardado no histórico. */
export interface AppEvent {
  at: number;
  app: string;
  type: EventType;
  detail?: string;
}

/** Quantas medições o daemon guarda: cinco minutos, uma a cada 5 segundos. */
export const MAX_SAMPLES = 60;

export interface MetricSample {
  at: number;
  cpuPercent: number;
  memoryBytes: number;
}

/** Um app como mostrado para a pessoa. */
export interface AppView {
  /** Número curto para usar nos comandos, como no pm2. */
  id: number;
  key: string;
  status: AppStatus;
  ports: number[];
  cpuPercent: number;
  memoryBytes: number;
  startedAt?: number;
  restarts: number;
  /** Ausente se o app não tem checagem ou não está rodando. */
  health?: HealthStatus;
  error?: string;
}

/** Tudo sobre um app, para o describe e o monit. */
export interface AppDetails extends AppView {
  /** Ausente se o app saiu da configuração. */
  config?: AppConfig;
  cwd?: string;
  healthUrl?: string;
  outLogPath: string;
  errorLogPath: string;
  processes: Array<{ pid: number; name: string; memoryBytes: number }>;
  peakMemoryBytes: number;
  samples: MetricSample[];
}

/** Variáveis do terminal de quem chamou, para o app rodar como se fosse iniciado ali. */
interface WithEnv {
  env: Record<string, string>;
}

export type DaemonRequest =
  | { method: "ping" }
  | { method: "add"; cwd: string; name: string; app: AppConfig; project?: string }
  | ({ method: "start" | "restart" } & TargetQuery & WithEnv)
  | ({ method: "stop" | "list" | "delete" | "describe" | "flush" } & TargetQuery)
  | { method: "kill" };

export interface DaemonReply {
  apps: AppView[];
  errors: string[];
  /** Só na resposta ao "describe". */
  details?: AppDetails[];
  message?: string;
  /** Só na resposta ao "ping". */
  protocol?: number;
}

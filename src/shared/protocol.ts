import type { TargetQuery } from "../config/TargetResolver.ts";
import type { AppConfig } from "../config/types.ts";

/** O contrato entre a CLI e o daemon. Um futuro painel usaria os mesmos tipos. */

/**
 * Aumente quando um pedido mudar de formato. O daemon continua na memória depois de uma
 * atualização, e um antigo interpretaria errado os pedidos da CLI nova.
 */
export const PROTOCOL_VERSION = 8;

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

/** Um valor que o próprio app publica, com `pmx.metric`. */
export interface CustomMetric {
  name: string;
  value: number | string;
  unit?: string;
}

/** O HTTP de um app no último minuto. */
export interface HttpUsage {
  perMinute: number;
  /** Respostas 5xx. */
  failuresPerMinute: number;
  p50Ms?: number;
  p95Ms?: number;
}

export interface InsideSample {
  at: number;
  heapUsedBytes: number;
  loopDelayMs: number;
  perMinute?: number;
  p95Ms?: number;
}

/** O que o módulo do PMX vê de dentro de um app Node. */
export interface AppInside {
  /** O processo principal, de onde vêm o heap e o event loop. */
  pid: number;
  node: string;
  heapUsedBytes: number;
  heapTotalBytes: number;
  /** Quanto o event loop se atrasa: a metade das vezes e em 95% delas. */
  loopDelayMs: number;
  loopDelayP95Ms: number;
  /** Quanto do tempo o event loop passa ocupado, de 0 a 1. */
  loopUse?: number;
  /** Conexões, timers e arquivos abertos. */
  handles?: number;
  /** Ausente se o app ainda não respondeu nenhum pedido. */
  http?: HttpUsage;
  metrics: CustomMetric[];
  /** Os nomes das ações que o app registrou, com `pmx.action`. */
  actions: string[];
  samples: InsideSample[];
}

/** O que dá para pedir a um app: uma ação dele ou uma coleta de perfil. */
export type InsideRequest = { type: "action"; name: string } | { type: "profile"; kind: "cpu" | "memory" };

/**
 * O que dá para mudar em um app sem mexer no comando dele. O painel web usa isto, então nada
 * aqui pode permitir executar outra coisa na máquina.
 */
export interface AppSettings {
  autorestart: boolean;
  metrics: boolean;
  port?: number;
  health?: string;
  maxMemory?: string;
  restartAt?: string;
}

/** O que dá para fazer com um app além de iniciar e parar. */
export type ManageRequest =
  | { type: "settings"; settings: AppSettings }
  /** Zera a contagem de reinícios. */
  | { type: "reset" }
  /** Encerra um dos processos do app. */
  | { type: "kill-process"; pid: number };

export interface AppProcess {
  pid: number;
  name: string;
  memoryBytes: number;
  parentPid?: number;
  cpuPercent?: number;
  startedAt?: number;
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
  processes: AppProcess[];
  peakMemoryBytes: number;
  samples: MetricSample[];
  /** Só em apps Node com o módulo do PMX. */
  inside?: AppInside;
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
  | { method: "run"; key: string; run: InsideRequest }
  | { method: "manage"; key: string; manage: ManageRequest }
  | { method: "kill" };

export interface DaemonReply {
  apps: AppView[];
  errors: string[];
  /** Só na resposta ao "describe". */
  details?: AppDetails[];
  message?: string;
  /** Só na resposta ao "run": o que a ação devolveu, ou o perfil em JSON. */
  output?: string;
  /** Só na resposta ao "ping". */
  protocol?: number;
  /** Também no "ping": segue o que cada app escolheu guardar dos logs. Ausente em um daemon aberto antes de atualizar o PMX. */
  logLimits?: boolean;
}

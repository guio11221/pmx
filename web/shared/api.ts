import type { LinkAction, LinkApp, LinkLogLine, LinkManage, LinkSystem } from "../../src/shared/link.ts";
import type { AppEvent, InsideRequest } from "../../src/shared/protocol.ts";

/** O contrato entre o servidor do painel e a página. */

export interface UserInfo {
  name: string;
  email: string;
}

/** GET /api/session */
export interface SessionInfo {
  user?: UserInfo;
  /** Ainda não há nenhuma conta: a página mostra a criação da primeira. */
  setup: boolean;
}

/** POST /api/machines e POST /api/machines/:id/token. O token só aparece nesta resposta. */
export interface NewToken {
  id: string;
  token: string;
  /** O que rodar na máquina. */
  command: string;
}

/** Uma máquina e, se ela estiver conectada, o que está acontecendo nela agora. */
export interface MachineInfo {
  id: string;
  name: string;
  hostname?: string;
  version?: string;
  createdAt: number;
  lastSeenAt?: number;
  online: boolean;
  /** O PMX está no ar nessa máquina. */
  daemon: boolean;
  /** Relógio da máquina, que pode ser diferente do seu. */
  now: number;
  /** Ausente se a máquina está desconectada ou tem um PMX antigo. */
  system?: LinkSystem;
  apps: LinkApp[];
  /** Do mais antigo para o mais novo. */
  events: AppEvent[];
}

export type HistoryRange = "1h" | "24h" | "7d" | "30d";

export interface HistoryPoint {
  at: number;
  cpuAverage: number;
  cpuMax: number;
  memoryMax: number;
  /** Ausentes se o app não tinha o módulo do PMX. */
  heapMax?: number;
  loopDelayMax?: number;
  /** Ausentes também se o app não respondeu pedidos. */
  perMinute?: number;
  p95Max?: number;
}

/** GET /api/machines/:id/history?key=...&range=... */
export interface History {
  from: number;
  to: number;
  /** Tempo que cada ponto cobre. */
  stepMs: number;
  points: HistoryPoint[];
  events: AppEvent[];
}

/** GET /api/activity: algo que alguém fez pelo painel. */
export interface ActivityInfo {
  id: string;
  machineId: string;
  user: string;
  key: string;
  action: string;
  detail?: string;
  problem?: string;
  at: number;
}

export type IssueStatus = "open" | "resolved" | "ignored";

export interface HourPoint {
  at: number;
  /** Ausentes se o app não rodou nessa hora. */
  cpu?: number;
  memory?: number;
  errors: number;
}

/** GET /api/hours?days=...: as horas sem nada ficam de fora. */
export interface AppHours {
  machineId: string;
  key: string;
  hours: HourPoint[];
}

/** GET /api/issues?status=... */
export interface IssueInfo {
  id: string;
  machineId: string;
  key: string;
  kind: "error" | "crash";
  title: string;
  source?: string;
  status: IssueStatus;
  count: number;
  firstSeenAt: number;
  lastSeenAt: number;
  /** Das últimas 24 horas. */
  hours: HourPoint[];
}

/** GET /api/issues/:id */
export interface IssueDetail extends IssueInfo {
  stack: string;
  /** O log logo antes do erro. */
  before: string;
}

/** GET e PUT /api/alerts */
export interface AlertSettings {
  webhookUrl?: string;
  crashed: boolean;
  gaveUp: boolean;
  unhealthy: boolean;
  issue: boolean;
  offline: boolean;
  offlineSeconds: number;
}

export interface LogTarget {
  machineId: string;
  key: string;
}

/** Quantos logs dá para acompanhar juntos. */
export const MAX_LOGS = 20;

export interface ApiError {
  message: string;
}

/** Da página para o servidor, em /live. */
export type PageMessage =
  /** Acompanha estes logs, e só eles. */
  | { type: "logs"; targets: LogTarget[] }
  | { type: "action"; id: string; machineId: string; method: LinkAction; keys: string[] }
  /** Uma ação do próprio app, ou um perfil dele. */
  | { type: "run"; id: string; machineId: string; key: string; run: InsideRequest }
  /** Configurações, processos e arquivos de log de um app. */
  | { type: "manage"; id: string; machineId: string; key: string; manage: LinkManage };

/** Do servidor para a página, em /live. */
export type LiveMessage =
  /** Todas as máquinas, ao conectar e quando a lista muda. */
  | { type: "machines"; machines: MachineInfo[] }
  | { type: "machine"; machine: MachineInfo }
  | { type: "log"; machineId: string; key: string; reset: boolean; lines: LinkLogLine[] }
  /** Os problemas mudaram: busque de novo. */
  | { type: "issues" }
  | { type: "result"; id: string; errors: string[]; output?: string };

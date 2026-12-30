import type { DatabaseRequest, FileRequest, LinkAction, LinkApp, LinkDatabase, LinkLogLine, LinkManage, LinkProject, LinkRepo, LinkSystem, LinkSetup, LinkTerminal, ProjectRequest, RepoRequest } from "../../src/shared/link.ts";
import type { AppEvent, EventType, InsideRequest } from "../../src/shared/protocol.ts";
import type { Grant, MachineAccess } from "./access.ts";

/** O contrato entre o servidor do painel e a página. */

export interface UserInfo {
  name: string;
  email: string;
  /** Se o login pede também um código do celular. */
  twoFactor: boolean;
  /** Criou a conta: cuida dos servidores, dos avisos e da equipe. Os outros foram convidados. */
  owner: boolean;
}

export interface MemberInfo {
  id: string;
  name: string;
  email: string;
  twoFactor: boolean;
  createdAt: number;
  /** Ausente se a pessoa não está em nenhum navegador. */
  lastSeenAt?: number;
  grants: Grant[];
}

export interface InviteInfo {
  id: string;
  email: string;
  expiresAt: number;
  grants: Grant[];
}

/** GET /api/team */
export interface TeamInfo {
  members: MemberInfo[];
  invites: InviteInfo[];
}

/** POST /api/team/invites. O link só aparece nesta resposta. */
export interface InviteLink {
  url: string;
}

/** POST /api/invite: o que a pessoa convidada vê antes de criar a senha. */
export interface InviteOffer {
  email: string;
  /** Quem convidou. */
  by: string;
}

/** GET /api/session */
export interface SessionInfo {
  user?: UserInfo;
  /** A chave desta tela, exigida em todo pedido. */
  key?: string;
  /** Este navegador tem um login: a tela assina isto e manda para POST /api/enter. */
  challenge?: string;
  /** Ainda não há nenhuma conta: a página mostra a criação da primeira. */
  setup: boolean;
  /** A senha está certa, e falta o código. */
  needsCode?: boolean;
}

/** GET /api/sessions: um navegador em que a conta está aberta. */
export interface AccessInfo {
  id: string;
  current: boolean;
  ip?: string;
  userAgent?: string;
  createdAt: number;
  lastSeenAt: number;
}

/** POST /api/machines e POST /api/machines/:id/token. O token só aparece nesta resposta. */
export interface NewToken {
  id: string;
  token: string;
  /** O que rodar na máquina. */
  command: string;
}

/** Uma máquina e, se ela estiver conectada, o que está acontecendo nela agora. */
export interface PanelApp extends LinkApp {
  /** O PMX está fora do ar: o app está cadastrado, e não se sabe mais nada dele. */
  off?: boolean;
}

export interface MachineInfo {
  id: string;
  name: string;
  hostname?: string;
  /** O IP de onde ela se conectou ao painel. Ausente com a máquina desconectada. */
  ip?: string;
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
  /** Com o PMX fora do ar, os últimos que ele informou. */
  apps: PanelApp[];
  /** Do mais antigo para o mais novo. */
  events: AppEvent[];
  /** Apps que passaram de um limite de consumo e ainda não voltaram ao normal. */
  overLimits: OverLimit[];
  /** As pastas dos apps que têm um repositório remoto. Vazia com um PMX antigo. */
  repos: LinkRepo[];
  /** A última atualização de cada pasta. */
  releases: ReleaseInfo[];
  /** Ausente com a máquina desconectada, ou com um PMX antigo. */
  terminal?: LinkTerminal;
  /** O projeto que está sendo criado nela. */
  setup?: LinkSetup;
  /** Onde fica cada projeto. Vazia com um PMX antigo. */
  projects: LinkProject[];
  /** Os bancos que os apps usam. Vazia com um PMX antigo. */
  databases: LinkDatabase[];
  /** O que quem está vendo pode nela. O que a pessoa não pode ver já não vem. */
  access: MachineAccess;
}

/** Por quanto tempo os apps são acompanhados depois de uma atualização. */
export const RELEASE_WATCH_MS = 10 * 60_000;

/** "dismissed": a pessoa ficou com ela mesmo assim, ou não deu para acompanhar até o fim. */
export type ReleaseStatus = "watching" | "good" | "bad" | "dismissed";

/** Uma atualização feita pelo painel. */
export interface ReleaseInfo {
  id: string;
  root: string;
  apps: string[];
  /** Pelo relógio da máquina. */
  at: number;
  undoneAt?: number;
  from: { id: string; title: string };
  to: { id: string; title: string };
  status: ReleaseStatus;
  /** O que piorou, um por linha. */
  reasons: string[];
}

/** "memory" em MB, "latency" é o p95 em ms, e "errors", os erros somados no período. */
export type LimitMetric = "cpu" | "memory" | "latency" | "errors";

/** O maior período de um limite. */
export const MAX_LIMIT_MINUTES = 60;

/** GET e PUT /api/limits, com a lista inteira. Sem `machineId` e `key`, vale para os apps sem um limite próprio. */
export interface LimitRule {
  metric: LimitMetric;
  max: number;
  /** O período da média ou, nos erros, da soma. */
  minutes: number;
  machineId?: string;
  key?: string;
}

export interface OverLimit {
  key: string;
  metric: LimitMetric;
  value: number;
  max: number;
  minutes: number;
  since: number;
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
  releases: ReleaseInfo[];
}

export interface MachineHistoryPoint {
  at: number;
  cpuAverage: number;
  cpuMax: number;
  memoryMax: number;
  memoryTotal: number;
  /** Ocupação do disco mais cheio, de 0 a 100. */
  diskMax?: number;
}

/** GET /api/machines/:id/usage?range=... */
export interface MachineHistory {
  from: number;
  to: number;
  stepMs: number;
  points: MachineHistoryPoint[];
}

/** Segundos no ar e fora dele em uma hora. O tempo parado de propósito não entra. */
export interface UptimeHour {
  at: number;
  up: number;
  down: number;
}

/** GET /api/uptime?days=...: as horas sem medição ficam de fora. */
export interface AppUptime {
  machineId: string;
  key: string;
  hours: UptimeHour[];
}

/** GET /api/outages?machineId=...&key=...: do mais novo para o mais antigo. */
export interface Outage {
  from: number;
  /** Ausente se nenhum evento disse que terminou. */
  to?: number;
  /** O que a começou. */
  type: EventType;
  detail?: string;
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
  /** Há commits novos no repositório de um projeto. */
  outdated: boolean;
  /** Os apps pioraram depois de uma atualização. */
  release: boolean;
  offlineSeconds: number;
}

export interface LogTarget {
  machineId: string;
  key: string;
}

/** Quantos logs dá para acompanhar juntos. */
export const MAX_LOGS = 50;

export interface ApiError {
  message: string;
}

/** A resposta de quem precisa confirmar a senha antes de usar o terminal ou os arquivos. */
export const TERMINAL_LOCKED = "Confirme sua senha para mexer neste servidor.";
/** A resposta à IDE enquanto o servidor não está ligado ao painel. Ela espera por ele. */
export const SERVER_OFFLINE = "O servidor está desconectado do painel.";

/** Da página para o servidor, em /live. */
export type PageMessage =
  /** Acompanha estes logs, e só eles. */
  | { type: "logs"; targets: LogTarget[] }
  | { type: "action"; id: string; machineId: string; method: LinkAction; keys: string[] }
  /** Uma ação do próprio app, ou um perfil dele. */
  | { type: "run"; id: string; machineId: string; key: string; run: InsideRequest }
  /** Configurações, processos e arquivos de log de um app. */
  | { type: "manage"; id: string; machineId: string; key: string; manage: LinkManage }
  /** Confere ou sincroniza a pasta de um projeto. */
  | { type: "repo"; id: string; machineId: string; root: string; request: RepoRequest }
  /** Cria ou remove um projeto. Pede a senha confirmada, como o terminal. */
  | { type: "project"; id: string; machineId: string; request: ProjectRequest }
  /** Vê um banco, faz ou restaura um backup. Pede a senha confirmada, como o terminal. */
  | { type: "database"; id: string; machineId: string; request: DatabaseRequest }
  /** Lê ou muda um arquivo da máquina. Pede a senha confirmada, como o terminal. */
  | { type: "files"; id: string; machineId: string; request: FileRequest }
  /** `terminal`: um UUID escolhido pela página. `key`: abre na pasta deste app. `folder`: nesta pasta. */
  | { type: "terminal-open"; id: string; machineId: string; terminal: string; cols: number; rows: number; key?: string; folder?: string }
  /** Volta a um terminal que ficou aberto na máquina. */
  | { type: "terminal-attach"; id: string; machineId: string; terminal: string }
  | { type: "terminal-input"; terminal: string; data: string }
  | { type: "terminal-size"; terminal: string; cols: number; rows: number }
  | { type: "terminal-read"; terminal: string; count: number }
  | { type: "terminal-close"; terminal: string };

/** Do servidor para a página, em /live. */
export type LiveMessage =
  /** Todas as máquinas, ao conectar e quando a lista muda. */
  | { type: "machines"; machines: MachineInfo[] }
  | { type: "machine"; machine: MachineInfo }
  | { type: "log"; machineId: string; key: string; reset: boolean; lines: LinkLogLine[] }
  /** Os problemas mudaram: busque de novo. */
  | { type: "issues" }
  | { type: "result"; id: string; errors: string[]; output?: string }
  /** `reset`: é tudo o que estava na tela, e não uma continuação. */
  | { type: "terminal-data"; terminal: string; data: string; reset: boolean }
  | { type: "terminal-exit"; terminal: string; problem?: string }
  /** Passou muito tempo sem uso: a senha precisa ser confirmada de novo. */
  | { type: "terminal-locked"; terminal: string };

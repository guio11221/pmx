import type { AppEvent, AppInside, AppProcess, AppSettings, AppView, InsideRequest, ManageRequest, MetricSample } from "./protocol.ts";

/** O contrato entre o agente, que roda ao lado do daemon, e o painel web. */

/** Aumente quando uma mensagem mudar de formato. */
export const LINK_PROTOCOL = 1;

/** Códigos com que o painel encerra uma conexão que não adianta repetir. */
export const CLOSE_CODES = { badToken: 4001, badProtocol: 4002, replaced: 4003 } as const;

/** De quanto em quanto o painel fala com o agente. Sem notícia por mais tempo, a conexão caiu. */
export const HEARTBEAT_MS = 25_000;

/** Um app como o painel o recebe. Sem o "env" da configuração, que pode ter senhas. */
export interface LinkApp extends AppView {
  command?: string;
  cwd?: string;
  maxMemoryBytes?: number;
  peakMemoryBytes: number;
  processes: AppProcess[];
  samples: MetricSample[];
  inside?: AppInside;
  /** Ausente em um PMX antigo, que não aceita o pedido "manage", e se o app saiu da configuração. */
  settings?: AppSettings;
}

export interface LinkLogLine {
  source: "out" | "error";
  text: string;
}

export interface LogFileInfo {
  name: string;
  source: LinkLogLine["source"];
  sizeBytes: number;
  modifiedAt: number;
}

/** Uma linha achada nos arquivos, com as que estão em volta. */
export interface LogMatch {
  file: string;
  source: LinkLogLine["source"];
  line: number;
  text: string;
  before: string[];
  after: string[];
}

export interface LogSearch {
  matches: LogMatch[];
  /** Há outras, mais antigas. */
  more: boolean;
}

export interface LogChunk {
  text: string;
  /** Onde continuar. Ausente no fim do arquivo. */
  next?: number;
}

/** O que o painel pede sobre um app. As consultas aos logs respondem em JSON, no `output`. */
export type LinkManage =
  | ManageRequest
  | { type: "clear-logs" }
  | { type: "log-files" }
  | { type: "search-logs"; query: string; onlyErrors: boolean; skip: number }
  | { type: "read-log"; name: string; offset: number };

/** Um disco onde há algum app, ou os dados do PMX. */
export interface LinkDisk {
  /** Onde ele está montado, como "C:\\" ou "/home". */
  name: string;
  usedBytes: number;
  totalBytes: number;
}

/** O computador onde o PMX está. */
export interface LinkSystem {
  cpuPercent: number;
  memoryBytes: number;
  totalMemoryBytes: number;
  cores: number;
  cpuModel: string;
  os: string;
  node: string;
  uptimeMs: number;
  /** Ausente em um PMX antigo. */
  disks?: LinkDisk[];
}

/** Um erro que apareceu no log de um app desde o último envio. */
export interface LinkIssue {
  app: string;
  count: number;
  title: string;
  source?: string;
  stack: string;
  before: string[];
}

export type LinkAction = "start" | "stop" | "restart";

export type AgentMessage =
  /** Sempre a primeira. O token vai aqui, e não no endereço, para não parar no log de um proxy. */
  | { type: "hello"; protocol: number; token: string; hostname: string; version: string }
  /** `daemon`: se o PMX está no ar. `events`: só os que ainda não foram enviados. */
  | { type: "state"; now: number; daemon: boolean; apps: LinkApp[]; events: AppEvent[]; system?: LinkSystem; issues?: LinkIssue[] }
  /** `reset`: são as linhas antigas, e não uma continuação. */
  | { type: "log"; key: string; reset: boolean; lines: LinkLogLine[] }
  /** `output`: o que uma ação do app devolveu, ou um perfil em JSON. */
  | { type: "result"; id: string; errors: string[]; output?: string };

export type PanelMessage =
  | { type: "welcome"; machine: string }
  /** `live`: alguém está olhando. `logs`: apps cujo log deve ser enviado. Repetida como sinal de vida. */
  | { type: "watch"; live: boolean; logs: string[] }
  | { type: "action"; id: string; method: LinkAction; keys: string[] }
  /** Só para um app que tem `inside`. Por isso não é preciso outra versão do contrato. */
  | { type: "run"; id: string; key: string; run: InsideRequest }
  /** Só para um app que tem `settings`. */
  | { type: "manage"; id: string; key: string; manage: LinkManage };

/** Situação do agente, para o "pmx link". */
export interface AgentStatus {
  url: string;
  state: "connecting" | "connected" | "refused";
  /** Nome da máquina no painel. */
  machine?: string;
  /** Por que não está conectado. */
  problem?: string;
}

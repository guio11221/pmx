import type { AppEvent, AppInside, AppView, InsideRequest, MetricSample } from "./protocol.ts";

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
  processes: Array<{ pid: number; name: string; memoryBytes: number }>;
  samples: MetricSample[];
  inside?: AppInside;
}

export interface LinkLogLine {
  source: "out" | "error";
  text: string;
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
  | { type: "run"; id: string; key: string; run: InsideRequest };

/** Situação do agente, para o "pmx link". */
export interface AgentStatus {
  url: string;
  state: "connecting" | "connected" | "refused";
  /** Nome da máquina no painel. */
  machine?: string;
  /** Por que não está conectado. */
  problem?: string;
}

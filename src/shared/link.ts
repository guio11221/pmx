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
  /** Quando foi escrita, em uma linha antiga. Ausente se o PMX não estava olhando. */
  at?: number;
}

export interface LogFileInfo {
  name: string;
  source: LinkLogLine["source"];
  sizeBytes: number;
  modifiedAt: number;
}

/** Quanto guardar dos logs de um app. */
export interface LogLimits {
  /** Tamanho em que um arquivo vira uma cópia e recomeça. */
  megabytes: number;
  copies: number;
  /** Por quantos dias uma cópia fica guardada. */
  days: number;
}

/** A resposta a "log-limits". */
export interface LogLimitsInfo extends LogLimits {
  /** O daemon que está no ar segue estes limites. Falso até ele ser trocado depois de uma atualização. */
  applied: boolean;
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
  | { type: "read-log"; name: string; offset: number }
  /** Estes três, só para uma máquina com `terminal.logs`. O primeiro responde com LogLimitsInfo. */
  | { type: "log-limits" }
  | { type: "set-log-limits"; limits: LogLimits }
  | { type: "delete-log"; name: string };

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

/** Um commit que está só de um lado. */
export interface LinkCommit {
  id: string;
  title: string;
  author: string;
  at: number;
}

/** "auth": falta entrar, ou o acesso não vale para este repositório. */
export interface RepoProblem {
  kind: "auth" | "network" | "other";
  text: string;
}

export type SyncStepStatus = "waiting" | "running" | "done" | "skipped" | "failed";

export interface SyncStep {
  /** O que ela faz, para a pessoa. */
  title: string;
  /** O comando, como seria digitado. */
  command: string;
  status: SyncStepStatus;
  /** O final do que o comando escreveu. */
  output: string;
}

/** Algo que o Git ou o SSH perguntou, como fariam em um terminal, e que espera uma resposta. */
export interface RepoQuestion {
  id: string;
  /** Como eles a escreveram: "Password for 'https://github.com':". */
  text: string;
  /** A resposta não deve aparecer na tela. */
  secret: boolean;
}

/** Uma sincronização em andamento, ou a última que terminou. */
export interface RepoSync {
  startedAt: number;
  finishedAt?: number;
  /** Só busca as novidades, para depois a pessoa ver o que vai mudar. */
  fetchOnly: boolean;
  /** Está voltando para a versão anterior. */
  undo?: boolean;
  steps: SyncStep[];
  question?: RepoQuestion;
  problem?: RepoProblem;
}

/** A última atualização feita pelo painel, enquanto a pasta continuar nela. */
export interface RepoRelease {
  from: LinkCommit;
  to: LinkCommit;
  /** Quando os apps passaram a rodar a versão nova. */
  at: number;
  undoneAt?: number;
  /** Na troca de ramo, o de antes. */
  fromBranch?: string;
  /** Todas as etapas deram certo. */
  done: boolean;
  /** O que há para baixar é só o que a pessoa já tirou ao voltar. */
  held: boolean;
}

/** Uma pasta com Git, ligada a um repositório remoto, onde roda pelo menos um app. */
export interface LinkRepo {
  root: string;
  /** Os apps que rodam nela. */
  apps: string[];
  branch: string;
  /** Endereço do repositório, sem usuário nem senha. */
  url: string;
  /** Commits só daqui, e só do repositório remoto. */
  ahead: number;
  behind: number;
  /** Arquivos do repositório alterados e sem commit. */
  changed: number;
  /** Os mais novos de cada lado. */
  incoming: LinkCommit[];
  outgoing: LinkCommit[];
  /** Quando o repositório remoto respondeu pela última vez. */
  checkedAt?: number;
  problem?: RepoProblem;
  /** O usuário da máquina que roda os comandos. As chaves usadas são as dele. */
  user: string;
  /** Há uma senha guardada nesta máquina para ele. */
  savedAnswers: boolean;
  /** Os commits foram baixados, mas uma etapa depois disso falhou. */
  unfinished: boolean;
  /** Ausente em um PMX antigo, ou se a pasta mudou por fora do painel. */
  release?: RepoRelease;
  sync?: RepoSync;
}

/** Um ramo do repositório remoto, com o último commit dele. */
export interface LinkBranch {
  name: string;
  at: number;
  title: string;
}

export interface SyncOptions {
  /** Guarda antes as alterações sem commit, com git stash. */
  stash: boolean;
  /** Envia os commits que só existem aqui. */
  push: boolean;
  install: boolean;
  build: boolean;
  restart: boolean;
}

/** O que o painel pede sobre um repositório. São sempre os mesmos comandos: nada aqui escolhe o que executar. */
export type RepoRequest =
  | { type: "check" }
  /** Busca as novidades podendo perguntar, como o "sync". */
  | { type: "connect" }
  /** `remember`: guarda em um arquivo desta máquina. Senão, vale até o agente reiniciar. */
  | { type: "answer"; id: string; value: string; remember: boolean }
  /** Desiste de responder, e o comando para. */
  | { type: "cancel" }
  /** Esquece as respostas guardadas. */
  | { type: "forget" }
  /** Responde assim que começa. O andamento vai no `sync` do repositório. */
  | { type: "sync"; options: SyncOptions }
  /** Responde com LinkBranch[]. Só para uma máquina com `terminal.projects`, como o "switch". */
  | { type: "branches" }
  /** Passa para outro ramo do repositório remoto. O andamento vai no `sync`. */
  | { type: "switch"; branch: string; options: SyncOptions }
  /** Volta para a versão de antes da última atualização. Só para um repositório com `release`. */
  | { type: "undo"; stash: boolean };

/** O terminal da máquina pelo painel. */
export interface LinkTerminal {
  /** Alguém liberou nela, com "pmx link --terminal". */
  enabled: boolean;
  /** Com que usuário ele abre. */
  user: string;
  /** Também aceita o pedido "files", com a mesma permissão. Ausente em um PMX antigo. */
  files?: boolean;
  /** Também cria e remove projetos e troca de ramo. Ausente em um PMX antigo. */
  projects?: boolean;
  /** Também cuida dos bancos de dados. Ausente em um PMX antigo. */
  databases?: boolean;
  /** Também apaga um arquivo de log e muda quanto guardar deles. Não depende de `enabled`. Ausente em um PMX antigo. */
  logs?: boolean;
  /** Também move e duplica arquivos e mostra o que mudou no Git. Ausente em um PMX antigo. */
  ide?: boolean;
  /** Também roda o servidor da PMX IDE. Ausente em um PMX antigo. */
  editor?: boolean;
}

/** Um projeto cadastrado e a pasta dele. */
export interface LinkProject {
  name: string;
  folder: string;
}

/** Um app achado em um projeto novo. */
export interface SetupApp {
  name: string;
  command: string;
  /** Relativa à pasta do projeto. */
  cwd?: string;
  port?: number;
}

/** O que há em um projeto novo, para a pessoa conferir antes de rodar. */
export interface SetupPlan {
  name: string;
  /** Vêm do pmx.json do repositório, e só mudam nele. */
  fromFile: boolean;
  apps: SetupApp[];
  /** Há dependências para instalar, e um script para compilar. */
  install: boolean;
  build: boolean;
  /** As pastas dos apps, e o que há de .env em cada uma. */
  envs: Array<{ folder: string; exists: boolean; /** O nome do arquivo de exemplo. */ example?: string }>;
}

/** Um projeto que está sendo criado pelo painel. A máquina cria um de cada vez. */
export interface LinkSetup {
  /** Muda a cada projeto. */
  id: string;
  /** O endereço, sem usuário nem senha. */
  url: string;
  folder: string;
  /** "clone": baixando. "review": esperando a pessoa conferir. "install": instalando e iniciando. */
  stage: "clone" | "review" | "install" | "done";
  sync: RepoSync;
  plan?: SetupPlan;
}

/** O que o painel pede sobre projetos inteiros. Exige a mesma permissão do terminal, porque executa o que vier no repositório. */
export type ProjectRequest =
  /** Baixa e vê o que há nele, sem executar nada. O andamento vai no `setup`. */
  | { type: "clone"; url: string; folder: string; branch?: string }
  /** Instala, compila, cadastra e inicia. Com `fromFile`, o nome e os apps são os do arquivo. */
  | { type: "install"; id: string; name: string; apps: SetupApp[]; install: boolean; build: boolean }
  | { type: "answer"; id: string; value: string; remember: boolean }
  | { type: "cancel" }
  /** Tira da tela um que terminou, ou de que a pessoa desistiu. A pasta fica. */
  | { type: "close"; id: string }
  /** Para os apps e tira o projeto do PMX. `folder`: apaga também esta pasta, que precisa ser a dele. */
  | { type: "remove"; project: string; folder?: string };

/** "auto": no horário. "manual": alguém pediu. "before": feito antes de restaurar outro. */
export type BackupKind = "auto" | "manual" | "before";

export interface DatabaseBackup {
  file: string;
  at: number;
  kind: BackupKind;
  bytes: number;
}

/** Todo dia, no relógio da máquina. */
export interface BackupSchedule {
  /** "03:00" */
  time: string;
  /** Quantos automáticos ficam guardados. */
  keep: number;
}
export const MAX_KEPT_BACKUPS = 90;

/** O que está sendo feito em um banco. */
export interface DatabaseJob {
  kind: "backup" | "restore";
  startedAt: number;
  step: "waiting" | "stop-apps" | "backup" | "restore" | "finish";
  /** Quanto o backup já ocupa. */
  bytes?: number;
}

/** Como terminou o último backup ou a última restauração. */
export interface DatabaseResult {
  kind: DatabaseJob["kind"];
  auto: boolean;
  at: number;
  ms: number;
  problem?: string;
  /** Não deu certo, e o PMX ainda vai tentar de novo sozinho. */
  retrying?: boolean;
}

/** Um banco PostgreSQL que os apps da máquina usam. A senha dele nunca vem. */
export interface LinkDatabase {
  id: string;
  name: string;
  host: string;
  port: number;
  /** Ausentes se nenhum app usa mais este banco: só os backups continuam. */
  user?: string;
  file?: string;
  apps: string[];
  bytes?: number;
  /** A versão do PostgreSQL. */
  major?: number;
  /** Por que não deu para entrar nele. */
  problem?: string;
  schedule?: BackupSchedule;
  last?: DatabaseResult;
  job?: DatabaseJob;
  /** Onde os backups ficam. */
  folder: string;
  /** Do mais novo para o mais antigo. */
  backups: DatabaseBackup[];
}

export interface DatabaseConnection {
  pid: number;
  user?: string;
  app?: string;
  client?: string;
  /** Como o PostgreSQL diz: "active", "idle", "idle in transaction". */
  state: string;
  /** Quando a consulta começou. */
  since: number;
  query?: string;
  /** Espera outra conexão soltar o que ela precisa. */
  waiting?: boolean;
}

export interface DatabaseTable {
  schema: string;
  name: string;
  /** Com os índices. */
  bytes: number;
  /** Uma estimativa do próprio PostgreSQL. */
  rows: number;
  /** Linhas apagadas ou trocadas que ainda ocupam espaço. */
  dead: number;
}

export interface SlowQuery {
  query: string;
  calls: number;
  totalMs: number;
  meanMs: number;
  rows: number;
}

/** Como um banco está agora. */
export interface DatabaseOverview {
  version: string;
  bytes: number;
  startedAt: number;
  /** O relógio do banco. */
  now: number;
  maxConnections: number;
  /** De todos os bancos do mesmo PostgreSQL, que dividem o limite. */
  usedConnections: number;
  /** De 0 a 1: quanto foi lido da memória, sem ir ao disco. */
  cacheHit?: number | null;
  connections: DatabaseConnection[];
  tables: DatabaseTable[];
  tableCount: number;
  /** Ausente se o pg_stat_statements não está ligado. */
  slow?: SlowQuery[];
}

/** O que o painel pede sobre um banco, com a mesma permissão do terminal. `file`: um dos backups da lista. */
export type DatabaseRequest =
  /** Responde com um DatabaseOverview. */
  | { type: "overview"; id: string }
  /** Respondem assim que começam. O andamento vai no `job`. */
  | { type: "backup"; id: string }
  /** Troca tudo o que há no banco. Antes, faz um backup. */
  | { type: "restore"; id: string; file: string; stopApps: boolean }
  | { type: "cancel"; id: string }
  | { type: "delete-backup"; id: string; file: string }
  /** Sem o `schedule`, desliga. */
  | { type: "schedule"; id: string; schedule?: BackupSchedule }
  /** `since`: o da lista, para não encerrar outra. */
  | { type: "end-connection"; id: string; pid: number; since: number };

/** O maior arquivo que dá para editar na página. */
export const MAX_EDIT_BYTES = 2 * 1024 * 1024;
/** Quanto de um arquivo vai em cada mensagem, ao baixar e ao enviar. */
export const FILE_PART_BYTES = 1024 * 1024;

/** O que o painel pede sobre um arquivo ou uma pasta. `path`: o caminho completo. */
export type FileRequest =
  /** Com o caminho vazio, a pasta do usuário. Responde com um FileList. */
  | { type: "list"; path: string }
  /** Responde com um FileContent. */
  | { type: "read"; path: string }
  /** `version`: a que foi lida, para não apagar a mudança de outra pessoa. Sem ela, cria um arquivo. Responde com a nova. */
  | { type: "write"; path: string; content: string; version?: string }
  /** Responde com FileBackup[]. */
  | { type: "backups"; path: string }
  /** Responde com o texto dela. */
  | { type: "read-backup"; path: string; at: number }
  /** Os nomes de tudo o que há na pasta e nas de dentro. Responde com um FileFind. */
  | { type: "find"; path: string }
  /** Responde com um FileSearch. */
  | FileSearchRequest
  | { type: "create-folder"; path: string }
  | { type: "rename"; path: string; name: string }
  /** Estes e os do Git, só para uma máquina com `terminal.ide`. Leva para outra pasta. */
  | { type: "move"; path: string; folder: string }
  /** Uma cópia do arquivo na mesma pasta. */
  | { type: "copy"; path: string; name: string }
  | GitRequest
  | { type: "delete"; path: string }
  /** Responde com um pedaço em base64 e o tamanho total. */
  | { type: "download"; path: string; offset: number }
  /** `data` em base64. `replace`: troca o arquivo que já existir. */
  | { type: "upload"; path: string; offset: number; data: string; last: boolean; replace: boolean };

/** `files`: a partir da raiz do repositório, como vêm no GitStatus. */
export type GitRequest =
  /** Responde com um GitStatus. */
  | { type: "git-status"; path: string }
  /** Responde com um GitOriginal. */
  | { type: "git-original"; path: string }
  | { type: "git-discard"; path: string; files: string[] }
  | { type: "git-commit"; path: string; files: string[]; message: string };

export interface GitFile {
  path: string;
  state: "changed" | "new" | "deleted" | "conflict";
  /** O Git ainda nem sabe dele. */
  untracked?: boolean;
}

export interface GitStatus {
  /** Ausente se a pasta não está em um repositório. */
  root?: string;
  branch?: string;
  /** O ramo remoto, como "origin/master". */
  upstream?: string;
  /** Commits só daqui e só de lá, na última vez que o Git buscou. */
  ahead: number;
  behind: number;
  files: GitFile[];
  cut?: boolean;
}

export interface GitOriginal {
  content?: string;
}

/** Procura um texto nos arquivos da pasta e das de dentro. */
export interface FileSearchRequest {
  type: "search";
  path: string;
  query: string;
  matchCase: boolean;
  wholeWord: boolean;
}

export interface FileFind {
  /** A partir da pasta pedida. */
  files: string[];
  /** Havia mais do que o limite. */
  cut: boolean;
}

/** Uma linha que tem o texto. `text`: ela ou um trecho dela, e `at`, onde nele está o que foi achado. */
export interface FileMatch {
  file: string;
  line: number;
  column: number;
  text: string;
  at: number;
}

export interface FileSearch {
  matches: FileMatch[];
  cut: boolean;
}

export interface FileEntry {
  name: string;
  kind: "file" | "folder" | "other";
  link?: boolean;
  bytes: number;
  changedAt: number;
}

export interface FileList {
  path: string;
  /** Ausente na raiz. */
  parent?: string;
  separator: string;
  entries: FileEntry[];
  /** Pode ser maior que a lista, que tem um limite. */
  total: number;
}

export interface FileContent {
  content: string;
  version: string;
}

/** O que um arquivo tinha antes de uma mudança feita pelo painel. */
export interface FileBackup {
  at: number;
  bytes: number;
}

/** O servidor da PMX IDE em uma máquina. O `token` abre as conexões com ele. */
export type LinkEditor = { state: "installing"; percent: number } | { state: "ready"; token: string };

export const MAX_TERMINAL_COLS = 500;
export const MAX_TERMINAL_ROWS = 300;
/** Quanto pode ir em uma mensagem só. Um texto colado maior vai em partes. */
export const MAX_TERMINAL_INPUT = 32_000;

export type LinkAction = "start" | "stop" | "restart";

export type AgentMessage =
  /** Sempre a primeira. O token vai aqui, e não no endereço, para não parar no log de um proxy. */
  | { type: "hello"; protocol: number; token: string; hostname: string; version: string }
  /** `daemon`: se o PMX está no ar. `events`: só os que ainda não foram enviados. */
  | { type: "state"; now: number; daemon: boolean; apps: LinkApp[]; events: AppEvent[]; system?: LinkSystem; issues?: LinkIssue[]; repos?: LinkRepo[]; setup?: LinkSetup; projects?: LinkProject[]; databases?: LinkDatabase[]; terminal?: LinkTerminal }
  /** `reset`: são as linhas antigas, e não uma continuação. */
  | { type: "log"; key: string; reset: boolean; lines: LinkLogLine[] }
  /** `output`: o que uma ação do app devolveu, ou um perfil em JSON. */
  | { type: "result"; id: string; errors: string[]; output?: string }
  /** `reset`: é tudo o que estava na tela, e não uma continuação. */
  | { type: "terminal-data"; terminal: string; data: string; reset: boolean }
  /** `problem`: ele nem chegou a abrir. */
  | { type: "terminal-exit"; terminal: string; problem?: string };

export type PanelMessage =
  | { type: "welcome"; machine: string }
  /** `live`: alguém está olhando. `logs`: apps cujo log deve ser enviado. Repetida como sinal de vida. */
  | { type: "watch"; live: boolean; logs: string[] }
  | { type: "action"; id: string; method: LinkAction; keys: string[] }
  /** Só para um app que tem `inside`. Por isso não é preciso outra versão do contrato. */
  | { type: "run"; id: string; key: string; run: InsideRequest }
  /** Só para um app que tem `settings`. */
  | { type: "manage"; id: string; key: string; manage: LinkManage }
  /** Só para um repositório que a máquina enviou em `repos`. */
  | { type: "repo"; id: string; root: string; request: RepoRequest }
  /** Só para uma máquina que enviou `terminal.projects`. */
  | { type: "project"; id: string; request: ProjectRequest }
  /** Só para uma máquina que enviou `terminal.databases`. */
  | { type: "database"; id: string; request: DatabaseRequest }
  /** Só para uma máquina que enviou `terminal.files`. */
  | { type: "files"; id: string; request: FileRequest }
  /** Estes dois, só para uma máquina que enviou `terminal.editor`. O primeiro responde com um LinkEditor. */
  | { type: "editor-start"; id: string }
  /** Uma conexão da IDE espera no painel. A máquina a busca em /agent/tunnel, com o segredo na primeira mensagem. */
  | { type: "editor-tunnel"; id: string; secret: string }
  /** Só para uma máquina que enviou `terminal`. `owner`: quem abriu, para só ele voltar a este terminal. */
  | { type: "terminal-open"; id: string; terminal: string; owner: string; cols: number; rows: number; cwd?: string }
  | { type: "terminal-attach"; id: string; terminal: string; owner: string }
  /** Ninguém mais está olhando. */
  | { type: "terminal-detach"; terminal: string }
  | { type: "terminal-input"; terminal: string; data: string }
  | { type: "terminal-size"; terminal: string; cols: number; rows: number }
  /** Quanto a página já desenhou. */
  | { type: "terminal-read"; terminal: string; count: number }
  | { type: "terminal-close"; terminal: string };

/** Situação do agente, para o "pmx link". */
export interface AgentStatus {
  url: string;
  state: "connecting" | "connected" | "refused";
  /** Nome da máquina no painel. */
  machine?: string;
  /** Por que não está conectado. */
  problem?: string;
}

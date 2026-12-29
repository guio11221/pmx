import type { DaemonClient } from "../cli/DaemonClient.ts";
import { AppLogStream } from "../cli/logs/AppLogStream.ts";
import { EventStream } from "../cli/logs/EventStream.ts";
import { plain } from "../cli/ui/text.ts";
import { controlsOf } from "../config/ProjectRepository.ts";
import { parseMemory } from "../config/memory.ts";
import type { AgentMessage, LinkAction, LinkApp, LinkLogLine, LinkManage, LogChunk, LogFileInfo, LogLimitsInfo, LogSearch, RepoRequest } from "../shared/link.ts";
import type { AppDetails, AppEvent, InsideRequest } from "../shared/protocol.ts";
import { logLimits } from "../storage/logLimits.ts";
import { paths } from "../storage/paths.ts";
import { Databases } from "./databases/Databases.ts";
import { DiskReader } from "./DiskReader.ts";
import { ErrorCollector } from "./ErrorCollector.ts";
import { RepoWatcher } from "./git/RepoWatcher.ts";
import { LogArchive } from "./LogArchive.ts";
import { LogClock } from "./LogClock.ts";
import { Projects } from "./projects/Projects.ts";
import { SystemReader } from "./SystemReader.ts";

/** Eventos antigos enviados ao conectar, para o que houve durante uma falha de rede não se perder. */
const OLD_EVENTS = 300;
const LOG_LINES = 1000;

/** Lê do daemon e dos arquivos o que o painel mostra. Não sabe nada da conexão. */
export class AppReporter {
  private readonly client: DaemonClient;
  private events: { id: string; stream: EventStream } | undefined;
  private keys = new Set<string>();
  /** Onde os apps rodam. */
  folders: string[] = [];
  private readonly errors = new ErrorCollector();
  private readonly clock = new LogClock();
  private readonly system = new SystemReader();
  private readonly disks = new DiskReader();
  private readonly repos: RepoWatcher;
  readonly projects: Projects;
  readonly databases: Databases;
  private running: string[] = [];

  /** `onProgress`: uma sincronização andou, e vale enviar a situação antes da hora. */
  constructor(client: DaemonClient, onProgress: () => void = () => {}) {
    this.client = client;
    this.repos = new RepoWatcher((keys) => this.act("restart", keys), onProgress);
    this.projects = new Projects(client, this.repos.answers, onProgress);
    this.databases = new Databases({ act: (method, keys) => this.act(method, keys), running: () => this.running }, onProgress);
    this.clock.start(() => [...this.keys].flatMap((key) => Object.values(paths.appLogs(key))));
  }

  /** Volta a enviar os eventos antigos, em uma conexão nova. */
  restart(): void {
    this.events = undefined;
  }

  async state(): Promise<AgentMessage & { type: "state" }> {
    const answer = await this.client.requestIfRunning({ method: "describe", cwd: paths.home, targets: ["all"] });
    // Ao fechar, o daemon pode responder só com um erro. Sem a lista, não dá para dizer que não há apps.
    const reply = answer?.details && answer;
    const apps = (reply?.details ?? []).map(toLinkApp);
    if (reply) {
      this.keys = new Set(apps.map((app) => app.key));
      this.running = apps.filter((app) => app.status === "online" || app.status === "restarting").map((app) => app.key);
      this.folders = apps.flatMap((app) => app.cwd ?? []);
    }
    return {
      type: "state",
      now: Date.now(),
      daemon: reply !== undefined,
      apps,
      events: reply ? this.newEvents() : [],
      system: { ...this.system.read(), disks: this.disks.read([paths.home, ...apps.flatMap((app) => app.cwd ?? [])]) },
      issues: reply ? this.errors.collect(this.keys) : [],
      repos: this.repos.read(apps),
      setup: this.projects.setup,
      projects: this.projects.list(),
      databases: this.databases.read(),
    };
  }

  /** O painel só age sobre apps já cadastrados nesta máquina: não há como enviar um comando novo. */
  async act(method: LinkAction, keys: string[]): Promise<string[]> {
    const unknown = keys.filter((key) => !this.keys.has(key));
    if (unknown.length) return [`App não encontrado: ${unknown.join(", ")}`];
    const env = process.env as Record<string, string>;
    const reply = await this.client.requestIfRunning({ method, cwd: paths.home, targets: keys, env });
    return reply ? reply.errors : ["O PMX não está rodando nesta máquina."];
  }

  /** Executa algo que o próprio app oferece. */
  async run(key: string, run: InsideRequest): Promise<{ errors: string[]; output?: string }> {
    if (!this.keys.has(key)) return { errors: [`App não encontrado: ${key}`] };
    const reply = await this.client.requestIfRunning({ method: "run", key, run });
    return reply ? { errors: reply.errors, output: reply.output } : { errors: ["O PMX não está rodando nesta máquina."] };
  }

  /** Os outros controles de um app e a leitura dos arquivos de log dele. */
  async manage(key: string, manage: LinkManage): Promise<{ errors: string[]; output?: string }> {
    if (!this.keys.has(key)) return { errors: [`App não encontrado: ${key}`] };
    const archive = new LogArchive(key);
    const answer = (value: LogFileInfo[] | LogSearch | LogChunk | LogLimitsInfo) => ({ errors: [], output: JSON.stringify(value) });
    switch (manage.type) {
      case "log-files": return answer(archive.files());
      case "search-logs": return answer(await archive.search(manage.query, manage.onlyErrors, manage.skip));
      case "read-log": return answer(await archive.read(manage.name, manage.offset));
      case "log-limits": return answer({ ...logLimits.of(key), applied: (await this.client.requestIfRunning({ method: "ping" }))?.logLimits === true });
      case "set-log-limits":
        logLimits.set(key, manage.limits);
        return { errors: [] };
      case "delete-log":
        archive.delete(manage.name);
        return { errors: [] };
    }
    const reply = await this.client.requestIfRunning(manage.type === "clear-logs" ? { method: "flush", cwd: paths.home, targets: [key] } : { method: "manage", key, manage });
    return { errors: reply ? reply.errors : ["O PMX não está rodando nesta máquina."] };
  }

  /** Confere ou sincroniza uma pasta com o repositório remoto dela. */
  async repo(root: string, request: RepoRequest): Promise<{ errors: string[]; output?: string }> {
    if (request.type === "branches") return { errors: [], output: JSON.stringify(await this.repos.branches(root)) };
    return { errors: await this.repos.handle(root, request) };
  }

  /** Acompanha o log de um app, se ele existir. */
  openLog(key: string): { old: LinkLogLine[]; readNew: () => LinkLogLine[] } | undefined {
    if (!this.keys.has(key)) return undefined;
    const stream = new AppLogStream(key);
    const clean = (line: LinkLogLine): LinkLogLine => ({ ...line, text: plain(line.text) });
    const old = stream.tail(LOG_LINES).flatMap(({ source, file, lines, end }) => {
      const times = this.clock.timesOf(file, lines, end);
      return lines.map((text, i) => clean({ source, text, at: times[i] }));
    });
    return { old, readNew: () => stream.readNew().map(clean) };
  }

  private newEvents(): AppEvent[] {
    const keys = [...this.keys];
    const id = keys.join();
    if (this.events?.id === id) return this.events.stream.readNew();
    this.events = { id, stream: new EventStream(keys) };
    return this.events.stream.tail(OLD_EVENTS);
  }
}

function toLinkApp(app: AppDetails): LinkApp {
  // Campo a campo, para nada da configuração sair da máquina sem querer.
  return {
    id: app.id,
    key: app.key,
    status: app.status,
    ports: app.ports,
    cpuPercent: app.cpuPercent,
    memoryBytes: app.memoryBytes,
    startedAt: app.startedAt,
    restarts: app.restarts,
    health: app.health,
    error: app.error,
    command: app.config?.command,
    cwd: app.cwd,
    maxMemoryBytes: app.config?.maxMemory ? parseMemory(app.config.maxMemory) : undefined,
    peakMemoryBytes: app.peakMemoryBytes,
    processes: app.processes,
    samples: app.samples,
    inside: app.inside,
    settings: app.config && controlsOf(app.config),
  };
}

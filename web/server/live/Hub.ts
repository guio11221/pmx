import { randomUUID } from "node:crypto";
import type { FastifyBaseLogger } from "fastify";
import type { WebSocket } from "ws";
import { CLOSE_CODES, HEARTBEAT_MS, LINK_PROTOCOL, type AgentMessage, type DatabaseRequest, type FileRequest, type LinkAction, type LinkApp, type LinkDatabase, type LinkEditor, type LinkIssue, type LinkManage, type LinkProject, type LinkRepo, type LinkSetup, type LinkSystem, type LinkTerminal, type PanelMessage, type ProjectRequest } from "../../../src/shared/link.ts";
import type { AppEvent, AppSettings } from "../../../src/shared/protocol.ts";
import type { Level } from "../../shared/access.ts";
import { MAX_LOGS, SERVER_OFFLINE, TERMINAL_LOCKED, type LiveMessage, type LogTarget, type MachineInfo, type OverLimit, type PageMessage, type PanelApp, type ReleaseInfo } from "../../shared/api.ts";
import { hashSecret } from "../auth/secrets.ts";
import type { OpenSession, Sessions } from "../auth/Sessions.ts";
import { accessOf, can, NOT_ALLOWED, visible } from "../auth/Viewer.ts";
import type { Database } from "../database.ts";
import { HttpError } from "../http/HttpError.ts";
import type { Machine } from "../generated/client.ts";
import type { IssueStore } from "./IssueStore.ts";
import type { LimitWatcher } from "./LimitWatcher.ts";
import type { Notifier } from "./Notifier.ts";
import { number, readApps, readDatabaseRequest, readDatabases, readEvents, readFileRequest, readFolder, readIssues, readKey, readLogLines, readManage, readOutput, readProjectRequest, readProjects, readRepoRequest, readRepos, readRun, readSetup, readSystem, readTerminal, text } from "./readState.ts";
import type { Recorder } from "./Recorder.ts";
import type { ReleaseWatcher } from "./ReleaseWatcher.ts";
import { Terminals } from "./Terminals.ts";
import { Tunnels } from "./Tunnels.ts";
import type { UptimeStore } from "./UptimeStore.ts";

const HELLO_TIMEOUT_MS = 10_000;
/** Por endereço. Folga para muitos servidores da mesma rede voltarem juntos. */
const MAX_STRANGERS = 100;
/** Iniciar e parar um app pode demorar, mas não tanto. */
const ACTION_TIMEOUT_MS = 60_000;
const RECENT_EVENTS = 200;
const ACTIONS: LinkAction[] = ["start", "stop", "restart"];

interface Agent {
  socket: WebSocket;
  /** De onde ela se conectou. */
  ip: string;
  machine: Machine;
  daemon: boolean;
  now: number;
  system?: LinkSystem;
  apps: LinkApp[];
  /** A última notícia veio sem nenhum app. */
  empty?: boolean;
  events: AppEvent[];
  /** Ausente até a primeira notícia. */
  repos?: LinkRepo[];
  setup?: LinkSetup;
  projects?: LinkProject[];
  databases?: LinkDatabase[];
  terminal?: LinkTerminal;
  /** Quem espera a resposta de cada ação. */
  pending: Map<string, (result: Result) => void>;
  alive: boolean;
}

/** O que a máquina respondeu a uma ação. */
interface Result {
  errors: string[];
  output?: string;
}

interface Page {
  socket: WebSocket;
  session: OpenSession;
  logs: LogTarget[];
  alive: boolean;
  /** A vez de cada conferência do login: uma atrasada não desfaz uma mais nova. */
  checks: number;
}

/** Para onde vai o que as máquinas enviam. */
export interface Stores {
  recorder: Recorder;
  issues: IssueStore;
  uptime: UptimeStore;
  limits: LimitWatcher;
  releases: ReleaseWatcher;
  notifier: Notifier;
}

/** Liga as máquinas às páginas abertas: repassa a situação, os logs e as ações entre elas. */
export class Hub {
  readonly terminals: Terminals;
  readonly tunnels: Tunnels;
  /** Conexões de cada endereço que ainda não mostraram um token. */
  private readonly strangers = new Map<string, number>();
  private readonly db: Database;
  private readonly sessions: Sessions;
  private readonly recorder: Recorder;
  private readonly issues: IssueStore;
  private readonly notifier: Notifier;
  private readonly uptime: UptimeStore;
  private readonly limits: LimitWatcher;
  private readonly releases: ReleaseWatcher;
  private readonly log: FastifyBaseLogger;
  private closing = false;
  private readonly agents = new Map<string, Agent>();
  private readonly pages = new Set<Page>();
  private readonly timer: NodeJS.Timeout;

  constructor(db: Database, sessions: Sessions, { recorder, issues, uptime, limits, releases, notifier }: Stores, log: FastifyBaseLogger) {
    this.db = db;
    this.sessions = sessions;
    this.recorder = recorder;
    this.issues = issues;
    this.notifier = notifier;
    this.uptime = uptime;
    this.limits = limits;
    this.releases = releases;
    this.log = log;
    this.tunnels = new Tunnels(sessions);
    this.terminals = new Terminals({
      tell: (page, machineId, message) => {
        const agent = this.wholeServer(page, machineId);
        if (agent) send(agent.socket, message);
      },
      ask: async (page, machineId, message) => {
        const agent = this.wholeServer(page, machineId);
        return agent ? this.ask(agent, message) : failed("A máquina está desconectada.");
      },
      infoOf: (page, machineId) => this.wholeServer(page, machineId)?.terminal,
    });
    this.timer = setInterval(() => void this.beat().catch((e) => log.error(e)), HEARTBEAT_MS);
  }

  /** Uma máquina chegou. Só vale depois de um "hello" com um token conhecido. */
  addAgent(socket: WebSocket, ip: string): void {
    // Sem isto, um estranho abriria conexões sem fim só para ocupar o painel.
    const waiting = this.strangers.get(ip) ?? 0;
    if (waiting >= MAX_STRANGERS) return socket.terminate();
    this.strangers.set(ip, waiting + 1);
    let known = false;
    const identified = () => {
      if (known) return;
      known = true;
      const left = this.strangers.get(ip)! - 1;
      if (left) this.strangers.set(ip, left);
      else this.strangers.delete(ip);
    };
    let agent: Agent | undefined;
    // Em ordem: a mensagem seguinte espera o "hello" terminar de consultar o banco.
    let queue = Promise.resolve();
    const timeout = setTimeout(() => socket.close(CLOSE_CODES.badToken), HELLO_TIMEOUT_MS);
    socket.on("message", (data) => {
      const content = String(data);
      // Um terminal não espera o banco: a letra digitada precisa aparecer na hora.
      if (agent && content.startsWith('{"type":"terminal-')) {
        try {
          this.terminals.onAgentMessage(agent.machine.id, JSON.parse(content));
        } catch (e) {
          this.log.warn(e);
        }
        return;
      }
      queue = queue.then(async () => {
        const message = JSON.parse(content) as AgentMessage;
        if (agent) return this.onAgentMessage(agent, message);
        clearTimeout(timeout);
        agent = await this.welcome(socket, ip, message);
        if (agent) identified();
      }).catch((e) => {
        this.log.error(e);
        socket.close(1011);
      });
    });
    socket.on("pong", () => agent && (agent.alive = true));
    socket.on("error", (e) => this.log.warn(e));
    socket.on("close", () => {
      clearTimeout(timeout);
      identified();
      void queue.then(() => agent && this.removeAgent(agent));
    });
  }

  addPage(socket: WebSocket, session: OpenSession): void {
    const page: Page = { socket, session, logs: [], alive: true, checks: 0 };
    this.pages.add(page);
    socket.on("message", (data) => {
      this.onPageMessage(page, String(data)).catch((e) => {
        this.log.warn(e);
        socket.close(1008);
      });
    });
    socket.on("pong", () => (page.alive = true));
    socket.on("error", (e) => this.log.warn(e));
    socket.on("close", () => {
      this.pages.delete(page);
      this.terminals.pageClosed(page);
      this.updateWatches();
    });
    this.sendMachines(page).catch((e) => this.log.error(e));
    this.updateWatches();
    // As permissões podem ter mudado entre a conferência do pedido e a página entrar na lista.
    this.recheck(page).catch((e) => this.log.error(e));
  }

  /** Liga o servidor da PMX IDE na máquina, ou diz quanto falta para ele estar pronto. */
  async startEditor(session: OpenSession, machineId: string): Promise<LinkEditor> {
    const { errors: [error], output } = await this.askEditor(session, machineId, (id) => ({ type: "editor-start", id }));
    if (error || !output) throw new HttpError(409, error || "A máquina não respondeu como esperado.");
    return JSON.parse(output) as LinkEditor;
  }

  /** Uma conexão da PMX IDE com o servidor dela na máquina. */
  addTunnel(socket: WebSocket, session: OpenSession, machineId: string): void {
    if (!this.terminals.useSession(session.id)) return socket.close(4403);
    this.tunnels.add(socket, session, machineId, (secret) => this.askEditor(session, machineId, (id) => ({ type: "editor-tunnel", id, secret })));
  }

  private async askEditor(session: OpenSession, machineId: string, message: (id: string) => PanelMessage): Promise<Result> {
    const agent = this.wholeServer({ session }, machineId);
    // Antes da primeira notícia, não se sabe o que o PMX de lá sabe fazer.
    if (!agent?.repos) return failed(can(session.viewer, "full", machineId) ? SERVER_OFFLINE : NOT_ALLOWED);
    if (!agent.terminal?.editor) return failed("O PMX deste servidor é de uma versão anterior. Na pasta dele, rode npm run build e pmx link --restart. Os apps não param.");
    // O agente confere de novo: é ele quem manda no que pode acontecer lá.
    if (!agent.terminal.enabled) return failed("O acesso não foi liberado neste servidor. Rode nele: pmx link --terminal");
    return this.ask(agent, message);
  }

  /** A lista de máquinas mudou: criada ou removida. */
  async refreshPages(userId: string): Promise<void> {
    await Promise.all([...this.pages].filter((p) => p.session.viewer.accountId === userId).map((p) => this.sendMachines(p)));
  }

  issuesChanged(userId: string): void {
    this.sendToPages(userId, { type: "issues" });
  }

  /** O token mudou ou a máquina saiu do painel. */
  disconnectMachine(machineId: string): void {
    this.agents.get(machineId)?.socket.close(CLOSE_CODES.badToken);
  }

  /** Fecha as páginas de quem saiu ou trocou a senha, e aplica nas abertas as permissões que mudaram. */
  async recheckSessions(): Promise<void> {
    await Promise.all([this.tunnels.recheck(), ...[...this.pages].map((page) => this.recheck(page))]);
  }

  private async recheck(page: Page): Promise<void> {
    const check = ++page.checks;
    const session = await this.sessions.get(page.session.id);
    if (!session) {
      this.terminals.signedOut(page);
      // Até a conexão fechar de vez, o que ainda chegar por ela não vale nada.
      page.session = { ...page.session, viewer: { accountId: page.session.viewer.accountId, owner: false, grants: [] } };
      page.logs = [];
      return page.socket.close(4401);
    }
    if (check !== page.checks || JSON.stringify(session.viewer) === JSON.stringify(page.session.viewer)) return;
    // Antes de trocar: sem a permissão, já não daria para mandar fechar.
    this.terminals.revoke(page, (machineId) => can(session.viewer, "full", machineId));
    page.session = session;
    page.logs = page.logs.filter(({ machineId, key }) => can(session.viewer, "view", machineId, key));
    this.updateWatches();
    await this.sendMachines(page);
    send<LiveMessage>(page.socket, { type: "issues" });
  }

  close(): void {
    this.closing = true;
    clearInterval(this.timer);
    this.notifier.close();
    this.tunnels.closeAll();
    for (const { socket } of [...this.agents.values(), ...this.pages]) socket.close(1001);
  }

  private async welcome(socket: WebSocket, ip: string, message: AgentMessage): Promise<Agent | undefined> {
    if (message.type !== "hello" || typeof message.token !== "string") return void socket.close(CLOSE_CODES.badToken);
    if (message.protocol !== LINK_PROTOCOL) return void socket.close(CLOSE_CODES.badProtocol);
    const found = await this.db.machine.findUnique({ where: { tokenHash: hashSecret(message.token) } });
    if (!found) return void socket.close(CLOSE_CODES.badToken);
    const machine = await this.db.machine.update({
      where: { id: found.id },
      data: { hostname: text(message.hostname), version: text(message.version), lastSeenAt: new Date() },
    });
    if (socket.readyState !== socket.OPEN) return undefined;

    this.agents.get(machine.id)?.socket.close(CLOSE_CODES.replaced);
    const agent: Agent = { socket, ip: ip.replace(/^::ffff:/i, ""), machine, daemon: false, now: Date.now(), apps: [], events: [], pending: new Map(), alive: true };
    this.agents.set(machine.id, agent);
    send<PanelMessage>(socket, { type: "welcome", machine: machine.name });
    this.updateWatches();
    this.notifier.online(machine);
    return agent;
  }

  private async onAgentMessage(agent: Agent, message: AgentMessage): Promise<void> {
    if (this.agents.get(agent.machine.id) !== agent) return;
    switch (message.type) {
      case "state": {
        agent.daemon = message.daemon === true;
        agent.now = number(message.now);
        agent.system = readSystem(message.system);
        agent.apps = readApps(message.apps);
        const known = agent.repos;
        agent.repos = readRepos(message.repos);
        agent.setup = readSetup(message.setup);
        agent.projects = readProjects(message.projects);
        agent.terminal = readTerminal(message.terminal);
        const databases = readDatabases(message.databases);
        this.notifier.databases(agent.machine, agent.databases, databases, agent.now);
        agent.databases = databases;
        if (known) this.notifier.repos(agent.machine, known, agent.repos);
        const events = readEvents(message.events);
        agent.events = mergeEvents(agent.events, events);
        const issues = readIssues(message.issues);
        // Um PMX antigo manda uma lista vazia enquanto fecha, então só a segunda seguida vale.
        const empty = !agent.apps.length;
        if (agent.daemon && (!empty || agent.empty)) this.rememberApps(agent);
        agent.empty = empty;
        this.broadcast(agent);
        this.recorder.addUsage(agent.machine.id, agent.apps);
        if (agent.system) this.recorder.addSystem(agent.machine.id, agent.system);
        this.uptime.add(agent.machine.id, agent.apps);
        this.limits.add(agent.machine.id, agent.apps, issues);
        // Um problema no banco não pode parar o painel ao vivo.
        await this.checkLimits(agent).catch((e) => this.log.error(e));
        await this.record(agent, events, issues).catch((e) => this.log.error(e));
        await this.checkReleases(agent, events, issues).catch((e) => this.log.error(e));
        return;
      }
      case "log": {
        const key = readKey(message.key);
        if (!key) return;
        const log: LiveMessage = { type: "log", machineId: agent.machine.id, key, reset: message.reset === true, lines: readLogLines(message.lines) };
        for (const page of this.pages) if (page.logs.some((l) => l.machineId === agent.machine.id && l.key === key)) send(page.socket, log);
        return;
      }
      case "result":
        agent.pending.get(message.id)?.({ errors: Array.isArray(message.errors) ? message.errors.map(text) : [], output: readOutput(message.output) });
    }
  }

  private async onPageMessage(page: Page, data: string): Promise<void> {
    const message = JSON.parse(data) as PageMessage;
    if (message.type === "logs") {
      if (!Array.isArray(message.targets)) return;
      page.logs = message.targets.slice(0, MAX_LOGS).filter(({ machineId, key }) => readKey(key) && this.agentOf(page, machineId) && this.can(page, "view", machineId, key));
      // Fecha e reabre: as linhas antigas só vêm ao abrir, e outra página pode já estar acompanhando.
      this.updateWatches(page.logs);
      this.updateWatches();
    } else if (message.type === "action") {
      const id = String(message.id);
      send<LiveMessage>(page.socket, { type: "result", id, ...(await this.act(page, message)) });
    } else if (message.type === "run") {
      const id = String(message.id);
      send<LiveMessage>(page.socket, { type: "result", id, ...(await this.run(page, message)) });
    } else if (message.type === "manage") {
      const id = String(message.id);
      send<LiveMessage>(page.socket, { type: "result", id, ...(await this.manage(page, message)) });
    } else if (message.type === "repo") {
      const id = String(message.id);
      send<LiveMessage>(page.socket, { type: "result", id, ...(await this.repo(page, message)) });
    } else if (message.type === "project") {
      const id = String(message.id);
      send<LiveMessage>(page.socket, { type: "result", id, ...(await this.project(page, message)) });
    } else if (message.type === "database") {
      const id = String(message.id);
      send<LiveMessage>(page.socket, { type: "result", id, ...(await this.database(page, message)) });
    } else if (message.type === "files") {
      const id = String(message.id);
      send<LiveMessage>(page.socket, { type: "result", id, ...(await this.files(page, message)) });
    } else if (message.type === "terminal-open" || message.type === "terminal-attach") {
      const id = String(message.id);
      send<LiveMessage>(page.socket, { type: "result", id, ...(await this.openTerminal(page, message)) });
    } else if (message.type.startsWith("terminal-")) this.terminals.onPageMessage(page, message);
  }

  private async act(page: Page, { machineId, method, keys }: PageMessage & { type: "action" }): Promise<Result> {
    if (!ACTIONS.includes(method) || !Array.isArray(keys) || !keys.length || !keys.every(readKey)) return failed("Pedido inválido.");
    const agent = this.agentOf(page, machineId);
    if (!agent) return failed("A máquina está desconectada.");
    if (!keys.every((key) => this.can(page, "operate", machineId, key))) return failed(NOT_ALLOWED);
    this.log.info({ user: page.session.user.id, machineId, method, keys }, "ação");
    const result = await this.ask(agent, (id) => ({ type: "action", id, method, keys }));
    await this.audit(page, machineId, keys, method, undefined, result);
    return result;
  }

  /** Só o que o app ofereceu: a página não consegue executar outra coisa nele. */
  private async run(page: Page, { machineId, key, run }: PageMessage & { type: "run" }): Promise<Result> {
    const request = readRun(run);
    if (!request || !readKey(key)) return failed("Pedido inválido.");
    const agent = this.agentOf(page, machineId);
    if (!agent) return failed("A máquina está desconectada.");
    // Um perfil de memória mostra tudo o que o app tem nela, senhas inclusive.
    if (!this.can(page, request.type === "profile" ? "manage" : "operate", machineId, key)) return failed(NOT_ALLOWED);
    const inside = agent.apps.find((a) => a.key === key)?.inside;
    if (!inside || (request.type === "action" && !inside.actions.includes(request.name))) return failed("O app não oferece isto agora.");
    this.log.info({ user: page.session.user.id, machineId, key, run: request }, "ação do app");
    const result = await this.ask(agent, (id) => ({ type: "run", id, key, run: request }));
    await this.audit(page, machineId, [key], request.type, request.type === "action" ? request.name : request.kind, result);
    return result;
  }

  private async manage(page: Page, { machineId, key, manage }: PageMessage & { type: "manage" }): Promise<Result> {
    const request = readManage(manage);
    if (!request || !readKey(key)) return failed("Pedido inválido.");
    const agent = this.agentOf(page, machineId);
    if (!agent) return failed("A máquina está desconectada.");
    if (!this.can(page, READ_ONLY.includes(request.type) ? "view" : "manage", machineId, key)) return failed(NOT_ALLOWED);
    const app = agent.apps.find((a) => a.key === key);
    // Um agente antigo ignoraria o pedido, e a pessoa esperaria à toa.
    if (!app?.settings) return failed(app ? "Atualize o PMX desta máquina para usar isto." : "App não encontrado.");
    if (NEEDS_LOGS.includes(request.type) && !agent.terminal?.logs) return failed(OLD_AGENT);
    const result = await this.ask(agent, (id) => ({ type: "manage", id, key, manage: request }));
    if (!READ_ONLY.includes(request.type)) await this.audit(page, machineId, [key], request.type, describeManage(request, app.settings), result);
    return result;
  }

  /** A resposta de uma pergunta do Git só passa por aqui: não vai para o banco nem para o log do painel. */
  private async repo(page: Page, { machineId, root, request: asked }: PageMessage & { type: "repo" }): Promise<Result> {
    const request = readRepoRequest(asked);
    if (!request || typeof root !== "string") return failed("Pedido inválido.");
    const agent = this.agentOf(page, machineId);
    if (!agent) return failed("A máquina está desconectada.");
    const repo = agent.repos?.find((r) => r.root === root);
    if (!repo) return failed("Este projeto não está mais ligado a um repositório.");
    // A pasta pode ter apps de mais de um projeto, e o pedido mexe em todos.
    if (!this.can(page, "manage", machineId) && !(repo.apps.length && repo.apps.every((key) => this.can(page, "manage", machineId, key)))) return failed(NOT_ALLOWED);
    // Uma versão antiga não diz o usuário, nem entende estes pedidos.
    const changesBranch = request.type === "switch" || request.type === "branches";
    if (!repo.user || (request.type === "undo" && !repo.release) || (changesBranch && !agent.terminal?.projects)) return failed(OLD_AGENT);
    const result = await this.ask(agent, (id) => ({ type: "repo", id, root, request }));
    if (request.type === "sync") {
      const detail = [repo.behind && `${repo.behind} para baixar`, request.options.push && repo.ahead && `${repo.ahead} para enviar`].filter(Boolean).join(", ");
      await this.audit(page, machineId, repo.apps, "sync", detail ? `${repo.branch}: ${detail}` : repo.branch, result);
    } else if (request.type === "switch") await this.audit(page, machineId, repo.apps, "switch", `de ${repo.branch} para ${request.branch}`, result);
    else if (request.type === "undo") await this.audit(page, machineId, repo.apps, "undo", `de ${repo.release!.to.id} para ${repo.release!.from.id}`, result);
    else if (request.type === "forget") await this.audit(page, machineId, repo.apps, request.type, undefined, result);
    return result;
  }

  /** Criar um projeto executa o que vier no repositório, então pede o mesmo que o terminal. */
  private async project(page: Page, { machineId, request: asked }: PageMessage & { type: "project" }): Promise<Result> {
    const request = readProjectRequest(asked);
    if (!request) return failed("Pedido inválido.");
    const agent = this.agentOf(page, machineId);
    if (!agent) return failed("A máquina está desconectada.");
    if (!this.can(page, "full", machineId)) return failed(NOT_ALLOWED);
    if (!agent.terminal?.projects) return failed(OLD_AGENT);
    // O agente confere de novo: é ele quem manda no que pode acontecer lá.
    if (!agent.terminal.enabled) return failed("O acesso não foi liberado neste servidor. Rode nele: pmx link --terminal");
    if (!this.terminals.use(page)) return failed(TERMINAL_LOCKED);
    const { setup } = agent;
    const result = await this.ask(agent, (id) => ({ type: "project", id, request }));
    const said = describeProject(request, setup);
    if (said) await this.audit(page, machineId, [""], `project-${request.type}`, said, result);
    return result;
  }

  /** As consultas podem ter dados dos clientes, e restaurar troca tudo: pede o mesmo que o terminal. */
  private async database(page: Page, { machineId, request: asked }: PageMessage & { type: "database" }): Promise<Result> {
    const request = readDatabaseRequest(asked);
    if (!request) return failed("Pedido inválido.");
    const agent = this.agentOf(page, machineId);
    if (!agent) return failed("A máquina está desconectada.");
    if (!this.can(page, "full", machineId)) return failed(NOT_ALLOWED);
    if (!agent.terminal?.databases) return failed(OLD_AGENT);
    if (!agent.terminal.enabled) return failed("O acesso não foi liberado neste servidor. Rode nele: pmx link --terminal");
    if (!this.terminals.use(page)) return failed(TERMINAL_LOCKED);
    const name = agent.databases?.find((db) => db.id === request.id)?.name ?? request.id;
    const result = await this.ask(agent, (id) => ({ type: "database", id, request }));
    if (request.type !== "overview") await this.audit(page, machineId, [""], `database-${request.type}`, describeDatabase(request, name), result);
    return result;
  }

  /** O que há nos arquivos só passa por aqui: não vai para o banco nem para o log do painel. */
  private async files(page: Page, { machineId, request: asked }: PageMessage & { type: "files" }): Promise<Result> {
    const request = readFileRequest(asked);
    if (!request) return failed("Pedido inválido.");
    const agent = this.agentOf(page, machineId);
    if (!agent) return failed("A máquina está desconectada.");
    if (!this.can(page, "full", machineId)) return failed(NOT_ALLOWED);
    if (!agent.terminal?.files) return failed(OLD_AGENT);
    if (!agent.terminal.ide && NEEDS_IDE.test(request.type)) return failed(OLD_AGENT);
    // O agente confere de novo: é ele quem manda no que pode acontecer lá.
    if (!agent.terminal.enabled) return failed("O acesso aos arquivos não foi liberado neste servidor. Rode nele: pmx link --terminal");
    if (!this.terminals.use(page)) return failed(TERMINAL_LOCKED);
    const result = await this.ask(agent, (id) => ({ type: "files", id, request }));
    const said = describeFile(request, result);
    if (said) await this.audit(page, machineId, [""], `file-${request.type}`, said, result);
    return result;
  }

  private async openTerminal(page: Page, message: PageMessage & { type: "terminal-open" | "terminal-attach" }): Promise<Result> {
    if (this.agentOf(page, message.machineId) && !this.can(page, "full", message.machineId)) return failed(NOT_ALLOWED);
    if (message.type === "terminal-attach") return this.terminals.open(page, message);
    const agent = this.agentOf(page, message.machineId);
    const app = agent?.apps.find((a) => a.key === message.key);
    const result = await this.terminals.open(page, message, app?.cwd ?? readFolder(message.folder));
    if (agent && result.errors[0] !== TERMINAL_LOCKED) {
      this.log.info({ user: page.session.user.id, machineId: agent.machine.id }, "terminal");
      await this.audit(page, agent.machine.id, [app?.key ?? ""], "terminal", agent.terminal && `como ${agent.terminal.user}`, result);
    }
    return result;
  }

  /** Guarda quem fez o quê. Uma falha aqui não pode esconder a resposta da ação. */
  private async audit(page: Page, machineId: string, keys: string[], action: string, detail: string | undefined, { errors }: Result): Promise<void> {
    // A máquina responde "projeto/app: motivo", então cada app fica só com o dele.
    const problemOf = (key: string) => (keys.length === 1 ? errors[0] : errors.find((e) => e.startsWith(`${key}: `)));
    const data = keys.map((key) => ({ machineId, userName: page.session.user.name, key, action, detail, problem: problemOf(key) }));
    await this.db.activity.createMany({ data }).catch((e) => this.log.error(e));
  }

  private async ask(agent: Agent, message: (id: string) => PanelMessage): Promise<Result> {
    const id = randomUUID();
    try {
      return await new Promise<Result>((resolve) => {
        agent.pending.set(id, resolve);
        setTimeout(resolve, ACTION_TIMEOUT_MS, failed("A máquina não respondeu a tempo. Confira a situação do app.")).unref();
        send(agent.socket, message(id));
      });
    } finally {
      agent.pending.delete(id);
    }
  }

  /** A máquina, se estiver conectada e quem está na página puder ver algo nela. O que pode fazer, cada pedido confere. */
  private agentOf({ session: { viewer } }: Pick<Page, "session">, machineId: string): Agent | undefined {
    const agent = this.agents.get(machineId);
    return agent?.machine.userId === viewer.accountId && accessOf(viewer, machineId) ? agent : undefined;
  }

  private can({ session: { viewer } }: Pick<Page, "session">, level: Level, machineId: string, key?: string): boolean {
    return can(viewer, level, machineId, key);
  }

  /** Para o que dá controle sobre a máquina toda, como um terminal. */
  private wholeServer(page: Pick<Page, "session">, machineId: string): Agent | undefined {
    return this.can(page, "full", machineId) ? this.agentOf(page, machineId) : undefined;
  }

  private removeAgent(agent: Agent): void {
    for (const resolve of agent.pending.values()) resolve(failed("A máquina se desconectou."));
    const { id, userId } = agent.machine;
    if (this.agents.get(id) !== agent) return; // Outra conexão já assumiu.
    this.agents.delete(id);
    this.terminals.machineGone(id);
    this.tunnels.machineGone(id);
    this.uptime.disconnected(id);
    this.limits.forget(id);
    this.releases.forget(id);
    if (!this.closing) this.notifier.offline(agent.machine).catch((e) => this.log.error(e));
    this.db.machine
      .updateMany({ where: { id }, data: { lastSeenAt: new Date() } })
      .then(() => this.refreshPages(userId))
      .catch((e) => this.log.error(e));
  }

  /** Sem o PMX, só o painel sabe quais apps a máquina tem. Grava apenas quando a lista muda. */
  private rememberApps({ machine, apps }: Agent): void {
    const lastApps = apps.map(({ id, key }) => ({ id, key }));
    if (JSON.stringify(lastApps) === JSON.stringify(savedApps(machine))) return;
    machine.lastApps = lastApps;
    this.db.machine.updateMany({ where: { id: machine.id }, data: { lastApps } }).catch((e) => this.log.error(e));
  }

  private broadcast(agent: Agent): void {
    const info = this.infoOf(agent.machine, agent);
    for (const page of this.pages) {
      if (page.session.viewer.accountId !== agent.machine.userId) continue;
      const machine = visible(info, page.session.viewer);
      if (machine) send<LiveMessage>(page.socket, { type: "machine", machine });
    }
  }

  private infoOf(machine: Machine, agent: Agent | undefined): Omit<MachineInfo, "access"> {
    return toInfo(machine, agent, agent ? this.limits.current(machine.id) : [], agent ? this.releases.current(machine.id) : []);
  }

  /** Avisa de quem passou de um limite de consumo, e de quem voltou ao normal. */
  private async checkLimits(agent: Agent): Promise<void> {
    const { machine } = agent;
    const changes = await this.limits.check(machine.id, machine.userId);
    if (!changes.passed.length && !changes.cleared.length) return;
    this.broadcast(agent);
    this.notifier.limits(machine, changes);
  }

  /** Avisa se os apps pioraram depois de uma atualização. */
  private async checkReleases(agent: Agent, events: AppEvent[], issues: LinkIssue[]): Promise<void> {
    const { machine, repos, now } = agent;
    const { changed, worse } = await this.releases.check(machine.id, repos ?? [], events, issues, now);
    if (changed) this.broadcast(agent);
    for (const release of worse) this.notifier.release(machine, release);
  }

  private sendToPages(userId: string, message: LiveMessage): void {
    for (const page of this.pages) if (page.session.viewer.accountId === userId) send(page.socket, message);
  }

  /** Grava os eventos e os problemas, e avisa do que for novidade. */
  private async record({ machine, now }: Agent, events: AppEvent[], errors: LinkIssue[]): Promise<void> {
    const added = await this.recorder.addEvents(machine.id, events);
    this.notifier.events(machine, added, now);
    await this.issues.addEvents(machine.id, added); // O aviso de um evento já saiu acima.
    const news = await this.issues.addErrors(machine.id, errors);
    if (added.length || errors.length) this.issuesChanged(machine.userId);
    const keys = new Map(news.length ? await Promise.all(errors.map(async ({ app }) => [await this.recorder.appId(machine.id, app), app] as const)) : []);
    this.notifier.issues(machine, news.map((issue) => ({ ...issue, app: keys.get(issue.appId)! })));
  }

  private async sendMachines(page: Page): Promise<void> {
    const machines = await this.db.machine.findMany({ where: { userId: page.session.viewer.accountId }, orderBy: { createdAt: "asc" } });
    send<LiveMessage>(page.socket, { type: "machines", machines: machines.flatMap((m) => visible(this.infoOf(m, this.agents.get(m.id)), page.session.viewer) ?? []) });
  }

  /** Diz a cada máquina o que alguém está olhando, para ela não enviar nada à toa. */
  private updateWatches(except: LogTarget[] = []): void {
    for (const agent of this.agents.values()) {
      const pages = [...this.pages].filter((p) => this.agentOf(p, agent.machine.id));
      const logs = new Set(pages.flatMap((p) => p.logs.filter((l) => l.machineId === agent.machine.id).map((l) => l.key)));
      for (const { machineId, key } of except) if (machineId === agent.machine.id) logs.delete(key);
      send<PanelMessage>(agent.socket, { type: "watch", live: pages.length > 0, logs: [...logs] });
    }
  }

  /** Derruba conexões mortas e confere os logins, que podem ter vencido. */
  private async beat(): Promise<void> {
    for (const peer of [...this.agents.values(), ...this.pages]) {
      if (!peer.alive) peer.socket.terminate();
      peer.alive = false;
      peer.socket.ping();
    }
    this.updateWatches();
    // Com a IDE aberta, a senha confirmada continua valendo. Ela não tem como contar cada tecla como uso.
    for (const id of this.tunnels.inUse) this.terminals.unlock(id);
    await this.recheckSessions();
  }
}

/** Consultas, que não mudam nada. */
const READ_ONLY: Array<LinkManage["type"]> = ["log-files", "search-logs", "read-log", "log-limits"];
const NEEDS_IDE = /^(git-|move$|copy$)/;
const NEEDS_LOGS: Array<LinkManage["type"]> = ["log-limits", "set-log-limits", "delete-log"];
const SETTING_NAMES: Record<keyof AppSettings, string> = { autorestart: "reinício automático", metrics: "métricas", port: "porta", health: "saúde", maxMemory: "limite de memória", restartAt: "reinício diário" };

/** Só o que mudou nas configurações, ou o processo encerrado. */
function describeManage(request: LinkManage, old: AppSettings): string | undefined {
  if (request.type === "kill-process") return `PID ${request.pid}`;
  if (request.type === "delete-log") return request.name;
  if (request.type === "set-log-limits") return `até ${request.limits.megabytes} MB por arquivo, ${request.limits.copies} cópias, ${request.limits.days} dias`;
  if (request.type !== "settings") return undefined;
  const say = (value: AppSettings[keyof AppSettings]) => (value === true ? "sim" : value === false ? "não" : (value ?? "desligado"));
  return (Object.keys(SETTING_NAMES) as Array<keyof AppSettings>).filter((name) => request.settings[name] !== old[name]).map((name) => `${SETTING_NAMES[name]}: ${say(request.settings[name])}`).join(", ") || "sem mudanças";
}

const OLD_AGENT = "O PMX deste servidor é de uma versão anterior. Na pasta dele, rode npm run build e pmx link --restart. Os apps não param.";

/** O que vale registrar de um projeto. Uma resposta ao Git, nunca. */
function describeProject(request: ProjectRequest, setup: LinkSetup | undefined): string | undefined {
  switch (request.type) {
    case "clone": return `${request.url.replace(/\/\/[^/@]*@/, "//")} em ${request.folder}`;
    case "install": return setup?.plan?.fromFile ? setup.plan.name : `${request.name}: ${request.apps.map((app) => app.command).join(", ")}`;
    case "remove": return request.folder === undefined ? request.project : `${request.project}, com a pasta ${request.folder}`;
    default: return undefined;
  }
}

function describeDatabase(request: DatabaseRequest, name: string): string {
  switch (request.type) {
    case "restore":
    case "delete-backup": return `${name}, o de ${new Date(parseInt(request.file, 10)).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })}`;
    case "schedule": return request.schedule ? `${name}: todo dia às ${request.schedule.time}, guardando ${request.schedule.keep}` : `${name}: desligado`;
    default: return name;
  }
}

/** O que vale registrar: o que muda algo, e o que sai da máquina. De um arquivo em partes, só a primeira ou a última. */
function describeFile(request: FileRequest, { errors }: Result): string | undefined {
  switch (request.type) {
    case "list":
    case "read":
    case "find":
    case "search":
    case "backups":
    case "git-status":
    case "git-original":
    case "read-backup": return undefined;
    case "copy":
    case "rename": return `${request.path} para ${request.name}`;
    case "move": return `${request.path} para ${request.folder}`;
    case "git-discard": return `${request.files.slice(0, 5).join(", ")}${request.files.length > 5 ? ` e mais ${request.files.length - 5}` : ""} em ${request.path}`;
    case "git-commit": return `${request.message.split("\n")[0]} (${request.path})`;
    case "download": return request.offset === 0 ? request.path : undefined;
    case "upload": return request.last || errors.length ? request.path : undefined;
    default: return request.path;
  }
}

const failed = (error: string): Result => ({ errors: [error] });

function send<T>(socket: WebSocket, message: T): void {
  if (socket.readyState === socket.OPEN) socket.send(JSON.stringify(message));
}

/** O agente reenvia os antigos ao reconectar. */
function mergeEvents(old: AppEvent[], added: AppEvent[]): AppEvent[] {
  if (!added.length) return old;
  const byId = new Map([...old, ...added].map((e) => [`${e.app} ${e.at} ${e.type}`, e]));
  return [...byId.values()].sort((a, b) => a.at - b.at).slice(-RECENT_EVENTS);
}

/** Campo a campo: o Postgres não guarda a ordem das chaves de um JSON. */
function savedApps({ lastApps }: Machine): Array<Pick<PanelApp, "id" | "key">> {
  return (lastApps as unknown as Array<Pick<PanelApp, "id" | "key">>).map(({ id, key }) => ({ id, key }));
}

function offApp(app: Pick<PanelApp, "id" | "key">): PanelApp {
  return { ...app, off: true, status: "stopped", ports: [], cpuPercent: 0, memoryBytes: 0, restarts: 0, peakMemoryBytes: 0, processes: [], samples: [] };
}

function toInfo(machine: Machine, agent: Agent | undefined, overLimits: OverLimit[], releases: ReleaseInfo[]): Omit<MachineInfo, "access"> {
  return {
    id: machine.id,
    name: machine.name,
    hostname: machine.hostname ?? undefined,
    ip: agent?.ip,
    version: machine.version ?? undefined,
    createdAt: machine.createdAt.getTime(),
    lastSeenAt: machine.lastSeenAt?.getTime(),
    online: agent !== undefined,
    daemon: agent?.daemon ?? false,
    now: agent?.now ?? Date.now(),
    system: agent?.system,
    apps: agent?.daemon ? agent.apps : savedApps(machine).map(offApp),
    events: agent?.events ?? [],
    overLimits,
    repos: agent?.repos ?? [],
    releases,
    terminal: agent?.terminal,
    setup: agent?.setup,
    projects: agent?.projects ?? [],
    databases: agent?.databases ?? [],
  };
}

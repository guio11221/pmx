import { splitKey } from "../../config/names.ts";
import type { AppDetails } from "../../shared/protocol.ts";
import { openInBrowser } from "../../system/openInBrowser.ts";
import type { Command, CommandContext } from "../Command.ts";
import type { DaemonClient } from "../DaemonClient.ts";
import { AppLogStream } from "../logs/AppLogStream.ts";
import { EventStream } from "../logs/EventStream.ts";
import { FullScreen, type Key } from "../monit/FullScreen.ts";
import { LogPane } from "../monit/LogPane.ts";
import { renderMonit, type MonitState } from "../monit/MonitView.ts";
import { parseTargets, withAll } from "../targetArgs.ts";

const REFRESH_MS = 2000;
/** Os logs vêm de arquivos locais, então podem ser lidos bem mais rápido que os dados. */
const LOG_REFRESH_MS = 250;
/** Linhas antigas de cada arquivo ao abrir um log. */
const LOG_LINES = 2000;
const RECENT_EVENTS = 10;
/** Tempo mínimo de um aviso na tela, para dar para ler. */
const MESSAGE_MS = 3000;

export class MonitCommand implements Command {
  readonly name = "monit";
  readonly aliases = [];
  readonly help = [["pmx monit [alvo...]", "painel ao vivo com gráficos e logs"]] as const;

  async run({ args, cwd, client }: CommandContext): Promise<void> {
    const query = parseTargets(args, cwd);
    const targets = withAll(query.targets, !query.targets.length);
    await new Monitor(client, cwd, targets).run();
  }
}

/** Mantém o estado do painel: busca os dados, trata as teclas e manda desenhar. */
class Monitor {
  private readonly client: DaemonClient;
  private readonly cwd: string;
  private readonly targets: string[];
  private readonly state: MonitState = { apps: [], log: new LogPane(), events: [] };
  private readonly screen: FullScreen;
  private readonly closed = Promise.withResolvers<void>();
  private logs: AppLogStream | undefined;
  private events: EventStream | undefined;
  private messageAt = 0;
  private timer: NodeJS.Timeout | undefined;
  private logTimer: NodeJS.Timeout | undefined;
  private isClosed = false;
  private busy = false;

  constructor(client: DaemonClient, cwd: string, targets: string[]) {
    this.client = client;
    this.cwd = cwd;
    this.targets = targets;
    this.screen = new FullScreen({ onKey: (key) => this.handleKey(key), onResize: () => this.draw() });
  }

  async run(): Promise<void> {
    await this.load(); // Antes de abrir a tela, para um alvo errado aparecer como erro comum.
    this.screen.open();
    try {
      this.draw();
      this.scheduleRefresh();
      this.logTimer = setInterval(() => this.followLogs(), LOG_REFRESH_MS);
      await this.closed.promise;
    } finally {
      this.isClosed = true;
      clearTimeout(this.timer);
      clearInterval(this.logTimer);
      this.screen.close();
    }
  }

  private get selected(): AppDetails | undefined {
    return this.state.apps.find((a) => a.key === this.state.selected);
  }

  private async load(): Promise<void> {
    const reply = await this.client.request({ method: "describe", cwd: this.cwd, targets: this.targets });
    if (reply.errors.length) throw new Error(reply.errors.join("\n"));
    // Na ordem em que aparecem na tela, para as setas andarem de linha em linha.
    this.state.apps = [...Map.groupBy(reply.details ?? [], (a) => splitKey(a.key).project).values()].flat();
    if (!this.selected) this.state.selected = this.state.apps[0]?.key;
    this.openLogs();
  }

  /** Troca o log e os eventos mostrados quando o app em destaque muda. */
  private openLogs(): void {
    const key = this.state.selected;
    if (this.logs?.key === key) return;
    this.logs = key ? new AppLogStream(key) : undefined;
    const blocks = this.logs?.tail(LOG_LINES) ?? [];
    this.state.log.replace(blocks.flatMap(({ source, lines }) => lines.map((text) => ({ source, text }))));
    this.events = key ? new EventStream([key]) : undefined;
    this.state.events = this.events?.tail(RECENT_EVENTS) ?? [];
  }

  private followLogs(): void {
    const lines = this.logs?.readNew() ?? [];
    const events = this.events?.readNew() ?? [];
    if (!lines.length && !events.length) return;
    this.state.log.push(lines);
    this.state.events = [...this.state.events, ...events].slice(-RECENT_EVENTS);
    this.draw();
  }

  private scheduleRefresh(): void {
    this.timer = setTimeout(async () => {
      try {
        await this.load();
        if (!this.busy && Date.now() - this.messageAt >= MESSAGE_MS) this.state.message = undefined;
      } catch (e) {
        this.notify((e as Error).message); // Continua tentando.
      }
      if (this.isClosed) return;
      this.draw();
      this.scheduleRefresh();
    }, REFRESH_MS);
  }

  private draw(): void {
    if (this.isClosed) return;
    const { columns, rows } = this.screen;
    this.screen.draw(renderMonit(this.state, columns, rows));
  }

  private notify(message: string | undefined): void {
    this.state.message = message;
    this.messageAt = Date.now();
  }

  private handleKey(key: Key): void {
    const { log } = this.state;
    if (key.interrupt) return this.closed.resolve();
    if (log.typing) this.typeSearch(key);
    else if (key.text === "q" || (key.name === "escape" && !this.goBack())) return this.closed.resolve();
    else if (!this.handleLogKey(key)) this.handleAppKey(key);
    this.draw();
  }

  private handleAppKey({ name, text }: Key): void {
    if (name === "up") this.move(-1);
    else if (name === "down") this.move(1);
    else if (text === "r") void this.act("restart");
    else if (text === "s") void this.act(this.isRunning ? "stop" : "start");
    else if (text === "o") void this.openApp();
  }

  /** Devolve `false` se a tecla não é do log. */
  private handleLogKey({ name, text }: Key): boolean {
    const { log } = this.state;
    if (name === "pageup") log.scrollPage(-1);
    else if (name === "pagedown") log.scrollPage(1);
    else if (name === "home") log.toStart();
    else if (name === "end") log.live();
    else if (text === "e") log.toggleErrors();
    else if (text === "l") log.expanded ? log.collapse() : (log.expanded = true);
    else if (text === "/") {
      // Com as linhas cortadas, a ocorrência poderia ficar fora da tela.
      log.expanded = true;
      log.typing = true;
      log.find("");
    } else if (log.search && text === "n") log.findNext(-1);
    else if (log.search && text === "N") log.findNext(1);
    else if (log.expanded && name === "up") log.scrollLines(-1);
    else if (log.expanded && name === "down") log.scrollLines(1);
    else return false;
    return true;
  }

  private typeSearch({ name, text }: Key): void {
    const { log } = this.state;
    if (name === "return" || name === "enter") log.typing = false;
    else if (name === "escape") {
      log.typing = false;
      log.find("");
    } else if (name === "backspace") log.find([...log.search].slice(0, -1).join(""));
    else if (text) log.find(log.search + text);
  }

  /** Esc desfaz um passo por vez. Devolve `false` se não há o que desfazer. */
  private goBack(): boolean {
    const { log } = this.state;
    if (log.search) log.find("");
    else if (log.expanded) log.collapse();
    else if (log.paused) log.live();
    else return false;
    return true;
  }

  private async openApp(): Promise<void> {
    const app = this.selected;
    if (!app) return;
    const port = app.config?.port ?? app.ports[0];
    if (app.status !== "online") this.notify(`${app.key} não está rodando.`);
    else if (!port) this.notify(`${app.key} não abriu nenhuma porta.`);
    else {
      const url = `http://localhost:${port}`;
      this.notify(`Abrindo ${url}`);
      await openInBrowser(url).catch((e: Error) => this.notify(e.message));
    }
    this.draw();
  }

  private get isRunning(): boolean {
    return this.selected?.status === "online" || this.selected?.status === "restarting";
  }

  private move(step: number): void {
    const { apps } = this.state;
    const index = apps.findIndex((a) => a.key === this.state.selected) + step;
    this.state.selected = apps[Math.max(0, Math.min(index, apps.length - 1))]?.key;
    this.openLogs();
  }

  /** Uma ação por vez, para um toque repetido não enfileirar reinícios. */
  private async act(method: "start" | "stop" | "restart"): Promise<void> {
    const key = this.state.selected;
    if (!key || this.busy) return;
    this.busy = true;
    this.notify(`${{ start: "Iniciando", stop: "Parando", restart: "Reiniciando" }[method]} ${key}...`);
    this.draw();
    try {
      const env = process.env as Record<string, string>;
      const reply = await this.client.request({ method, cwd: this.cwd, targets: [key], env });
      this.notify(reply.errors[0]);
      await this.load();
    } catch (e) {
      this.notify((e as Error).message);
    }
    this.busy = false;
    this.draw();
  }
}

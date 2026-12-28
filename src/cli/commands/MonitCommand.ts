import type { AppDetails } from "../../shared/protocol.ts";
import type { Command, CommandContext } from "../Command.ts";
import type { DaemonClient } from "../DaemonClient.ts";
import { LogReader } from "../logs/LogReader.ts";
import { FullScreen } from "../monit/FullScreen.ts";
import { renderMonit, type MonitState } from "../monit/MonitView.ts";
import { parseTargets, withAll } from "../targetArgs.ts";

const REFRESH_MS = 2000;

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
  private readonly state: MonitState = { apps: [], log: [] };
  private readonly screen: FullScreen;
  private readonly closed = Promise.withResolvers<void>();
  private timer: NodeJS.Timeout | undefined;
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
      await this.closed.promise;
    } finally {
      this.isClosed = true;
      clearTimeout(this.timer);
      this.screen.close();
    }
  }

  private get selected(): AppDetails | undefined {
    return this.state.apps.find((a) => a.key === this.state.selected);
  }

  private async load(): Promise<void> {
    const reply = await this.client.request({ method: "describe", cwd: this.cwd, targets: this.targets });
    if (reply.errors.length) throw new Error(reply.errors.join("\n"));
    this.state.apps = reply.details ?? [];
    if (!this.selected) this.state.selected = this.state.apps[0]?.key;
  }

  private scheduleRefresh(): void {
    this.timer = setTimeout(async () => {
      try {
        await this.load();
        if (!this.busy) this.state.message = undefined;
      } catch (e) {
        this.state.message = (e as Error).message; // Continua tentando.
      }
      if (this.isClosed) return;
      this.draw();
      this.scheduleRefresh();
    }, REFRESH_MS);
  }

  private draw(): void {
    if (this.isClosed) return;
    const { columns, rows } = this.screen;
    this.state.log = this.selected ? new LogReader(this.selected.logPath).tail(rows) : [];
    this.screen.draw(renderMonit(this.state, columns, rows));
  }

  private handleKey(key: string): void {
    if (key === "q" || key === "escape") return this.closed.resolve();
    if (key === "up") this.move(-1);
    else if (key === "down") this.move(1);
    else if (key === "r") void this.act("restart");
    else if (key === "s") void this.act(this.isRunning ? "stop" : "start");
  }

  private get isRunning(): boolean {
    return this.selected?.status === "online" || this.selected?.status === "restarting";
  }

  private move(step: number): void {
    const { apps } = this.state;
    const index = apps.findIndex((a) => a.key === this.state.selected) + step;
    this.state.selected = apps[Math.max(0, Math.min(index, apps.length - 1))]?.key;
    this.draw();
  }

  /** Uma ação por vez, para um toque repetido não enfileirar reinícios. */
  private async act(method: "start" | "stop" | "restart"): Promise<void> {
    const key = this.state.selected;
    if (!key || this.busy) return;
    this.busy = true;
    this.state.message = `${{ start: "Iniciando", stop: "Parando", restart: "Reiniciando" }[method]} ${key}...`;
    this.draw();
    try {
      const env = process.env as Record<string, string>;
      const reply = await this.client.request({ method, cwd: this.cwd, targets: [key], env });
      this.state.message = reply.errors[0];
      await this.load();
    } catch (e) {
      this.state.message = (e as Error).message;
    }
    this.busy = false;
    this.draw();
  }
}

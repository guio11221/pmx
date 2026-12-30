import * as vscode from "vscode";
import type { LinkAction } from "../../../src/shared/link.ts";
import type { MachineInfo, PanelApp } from "../../../web/shared/api.ts";
import { crashPlace, describeApp, formatLog, groupApps, isActive, nameOf, newProblems, statusOf, type Kind, type Problem, type Project } from "./apps.ts";
import { CodeLinks, LOG_NAME, showPlace } from "./CodeLinks.ts";
import { Live } from "./Live.ts";
import { log } from "./log.ts";
import type { PanelAccess } from "./PanelAccess.ts";

type Item = { project: Project } | { app: PanelApp };

/** Cada log aberto pesa no servidor. Passando disso, o mais antigo se fecha. */
const MAX_OPEN_LOGS = 10;
/** O mesmo aviso não se repete antes disso: um app que cai sem parar geraria uma enxurrada. */
const REPEAT_MS = 5 * 60_000;
const BUSY: Record<LinkAction, string> = { start: "iniciando", stop: "parando", restart: "reiniciando" };
const ICONS: Record<Kind, [icon: string, color: string]> = {
  ok: ["circle-filled", "testing.iconPassed"],
  wait: ["sync", "charts.yellow"],
  bad: ["error", "testing.iconFailed"],
  off: ["circle-outline", "disabledForeground"],
};

/** A aba do PMX: os apps do servidor desta janela, com as ações e os logs deles. */
export class AppsView implements vscode.TreeDataProvider<Item>, vscode.Disposable {
  private readonly changed = new vscode.EventEmitter<void>();
  readonly onDidChangeTreeData = this.changed.event;
  private readonly tree: vscode.TreeView<Item>;
  private readonly live: Live;
  private readonly logs = new Map<string, vscode.OutputChannel>();
  private readonly busy = new Map<string, LinkAction>();
  private readonly commands: vscode.Disposable[];
  private links: CodeLinks | undefined;
  private readonly authority: string;
  private machine: MachineInfo | undefined;
  /** A hora do último evento já visto. Ausente até o servidor se conectar. */
  private seenAt: number | undefined;
  private readonly toldAt = new Map<string, number>();

  constructor(access: () => Promise<PanelAccess | undefined>, authority: string) {
    this.authority = authority;
    this.tree = vscode.window.createTreeView("pmx.apps", { treeDataProvider: this });
    this.tree.message = "Conectando ao painel…";
    this.live = new Live(access, {
      machine: (machine) => this.show(machine),
      log: (key, lines, reset) => {
        const channel = this.logs.get(key);
        if (reset) channel?.replace(formatLog(lines));
        else channel?.append(formatLog(lines, Date.now()));
      },
      connection: (state) => {
        log.info({ on: "A aba dos apps está conectada.", retrying: "A aba dos apps está sem conexão.", ended: "O acesso da aba dos apps terminou." }[state]);
        if (state === "retrying") this.tree.message = "Sem conexão com o painel. Tentando de novo…";
        if (state === "ended") this.tree.message = "O acesso terminou. Clique em Abrir na IDE, no painel.";
      },
    });
    const act = (method: LinkAction) => vscode.commands.registerCommand(`pmx.${method}`, (item?: Item) => this.act(method, item));
    this.commands = [
      act("start"),
      act("stop"),
      act("restart"),
      vscode.commands.registerCommand("pmx.logs", (item?: Item) => item && "app" in item && this.openLog(item.app.key)),
      vscode.commands.registerCommand("pmx.site", (item?: Item) => item && "app" in item && openSite(item.app)),
      vscode.commands.registerCommand("pmx.panel", async () => {
        const panel = (await access())?.saved.panel;
        if (panel) await vscode.env.openExternal(vscode.Uri.parse(panel));
      }),
    ];
  }

  connect(): void {
    void this.live.connect();
  }

  /** Onde o app roda, de onde partem os caminhos do log dele. */
  private cwdOf(key: string): string | undefined {
    return this.machine?.apps.find((app) => app.key === key)?.cwd;
  }

  getChildren(item?: Item): Item[] {
    if (item) return "project" in item ? item.project.apps.map((app) => ({ app })) : [];
    return this.projects().map((project) => ({ project }));
  }

  getTreeItem(item: Item): vscode.TreeItem {
    if ("project" in item) return projectItem(item.project);
    const { app } = item;
    const busy = this.busy.get(app.key);
    const { kind, label } = statusOf(app);
    const [icon, color] = ICONS[kind];
    const result = new vscode.TreeItem(nameOf(app.key));
    result.id = `app:${app.key}`;
    result.description = busy ? `${BUSY[busy]}…` : describeApp(app);
    result.iconPath = busy ? new vscode.ThemeIcon("loading~spin") : new vscode.ThemeIcon(icon, new vscode.ThemeColor(color));
    result.contextValue = busy || app.off ? "app-waiting" : isActive(app) ? (app.ports.length ? "app-active-site" : "app-active") : "app-idle";
    result.tooltip = [`${app.key}: ${label}`, app.error, app.command, app.cwd].filter(Boolean).join("\n");
    result.accessibilityInformation = { label: `${nameOf(app.key)}, ${result.description}` };
    result.command = { command: "pmx.logs", title: "Ver o log", arguments: [item] };
    return result;
  }

  dispose(): void {
    this.live.close();
    this.links?.dispose();
    for (const each of [this.tree, this.changed, ...this.commands, ...this.logs.values()]) each.dispose();
  }

  private projects(): Project[] {
    return this.machine ? groupApps(this.machine, vscode.workspace.workspaceFolders?.[0]?.uri.path) : [];
  }

  private show(machine: MachineInfo | undefined): void {
    this.machine = machine;
    if (machine?.online) this.tellProblems(machine);
    this.tree.message = problemOf(machine);
    const bad = machine?.apps.filter((app) => statusOf(app).kind === "bad").length ?? 0;
    this.tree.badge = bad ? { value: bad, tooltip: bad === 1 ? "1 app com problema" : `${bad} apps com problema` } : undefined;
    this.changed.fire();
  }

  /** Avisa do que caiu agora. O que já estava assim ao abrir a janela aparece só no número do ícone. */
  private tellProblems(machine: MachineInfo): void {
    const since = this.seenAt;
    this.seenAt = Math.max(since ?? 0, ...machine.events.map(({ at }) => at)) || machine.now;
    if (since === undefined) return;
    const open = this.projects().find(({ isOpen }) => isOpen);
    for (const problem of newProblems(machine, since)) {
      const { app, type } = problem.event;
      // Os apps dos outros projetos têm as janelas deles.
      if (open && !open.apps.some(({ key }) => key === app)) continue;
      // Quem iniciou o app por aqui já recebe o motivo como resposta.
      if (type === "failed" && this.busy.has(app)) continue;
      const id = `${app} ${type}`;
      if (Date.now() - (this.toldAt.get(id) ?? 0) < REPEAT_MS) continue;
      this.toldAt.set(id, Date.now());
      void this.tellProblem(problem);
    }
  }

  private async tellProblem({ event, text }: Problem): Promise<void> {
    const { app: key, at, type } = event;
    const place = type === "unhealthy" ? undefined : crashPlace(await this.live.read(key), at, this.cwdOf(key));
    const method = type === "crashed" ? undefined : type === "unhealthy" ? "restart" : "start";
    const answer = await vscode.window.showErrorMessage(text, ...(place ? ["Ir ao código"] : []), "Ver o log", ...(method ? [method === "start" ? "Iniciar" : "Reiniciar"] : []));
    if (answer === "Ver o log") this.openLog(key);
    else if (answer === "Ir ao código") await showPlace(this.authority, place!, this.cwdOf(key));
    else if (answer && method) await this.run(method, key);
  }

  private async act(method: LinkAction, item: Item | undefined): Promise<void> {
    if (item && "app" in item) await this.run(method, item.app.key);
  }

  private async run(method: LinkAction, key: string): Promise<void> {
    if (this.busy.has(key)) return;
    this.busy.set(key, method);
    this.changed.fire();
    const errors = await this.live.act(method, [key]);
    this.busy.delete(key);
    this.changed.fire();
    if (!errors.length) return;
    const answer = await vscode.window.showErrorMessage(errors.join("\n"), "Ver o log");
    if (answer) this.openLog(key);
  }

  private openLog(key: string): void {
    const open = this.logs.get(key);
    if (open) return open.show(true);
    // O tipo "log" dá as cores de data, erro e aviso.
    const channel = vscode.window.createOutputChannel(`${LOG_NAME}${key}`, "log");
    this.logs.set(key, channel);
    const [oldest] = this.logs;
    if (this.logs.size > MAX_OPEN_LOGS && oldest) {
      oldest[1].dispose();
      this.logs.delete(oldest[0]);
    }
    channel.show(true);
    // O VS Code também faz links nos logs, sem conhecer os mapas do código. Entre dois, vale o registrado por último.
    this.links?.dispose();
    this.links = new CodeLinks(this.authority, (key) => this.cwdOf(key));
    this.live.follow([...this.logs.keys()]);
  }
}

/** Abre o app no navegador deste computador. O VS Code leva a porta do servidor até aqui, e ela não fica aberta para mais ninguém. */
async function openSite({ key, ports }: PanelApp): Promise<void> {
  const port = ports.length > 1 ? await vscode.window.showQuickPick(ports.map(String), { title: `Qual porta de ${key}?` }) : ports[0];
  if (port) await vscode.env.openExternal(vscode.Uri.parse(`http://localhost:${port}`));
}

function projectItem({ name, apps, isOpen }: Project): vscode.TreeItem {
  const running = apps.filter((app) => !app.off && app.status === "online").length;
  const item = new vscode.TreeItem(name, isOpen ? vscode.TreeItemCollapsibleState.Expanded : vscode.TreeItemCollapsibleState.Collapsed);
  item.id = `project:${name}`;
  item.description = `${running} de ${apps.length} rodando`;
  item.contextValue = "project";
  return item;
}

function problemOf(machine: MachineInfo | undefined): string | undefined {
  if (!machine) return "Este servidor saiu do painel.";
  if (!machine.online) return "O servidor está desconectado do painel.";
  if (!machine.daemon) return "O PMX está desligado neste servidor.";
  return machine.apps.length ? undefined : "Nenhum app neste servidor.";
}

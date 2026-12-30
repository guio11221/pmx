import * as vscode from "vscode";
import type { LinkAction } from "../../../src/shared/link.ts";
import type { MachineInfo, PanelApp } from "../../../web/shared/api.ts";
import { describeApp, formatLog, groupApps, isActive, nameOf, statusOf, type Kind, type Project } from "./apps.ts";
import { Live } from "./Live.ts";
import type { PanelAccess } from "./PanelAccess.ts";

type Item = { project: Project } | { app: PanelApp };

/** Cada log aberto pesa no servidor. Passando disso, o mais antigo se fecha. */
const MAX_OPEN_LOGS = 10;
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
  private machine: MachineInfo | undefined;

  constructor(access: () => Promise<PanelAccess | undefined>) {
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
      vscode.commands.registerCommand("pmx.panel", async () => {
        const panel = (await access())?.saved.panel;
        if (panel) await vscode.env.openExternal(vscode.Uri.parse(panel));
      }),
    ];
  }

  connect(): void {
    void this.live.connect();
  }

  getChildren(item?: Item): Item[] {
    if (item) return "project" in item ? item.project.apps.map((app) => ({ app })) : [];
    const folder = vscode.workspace.workspaceFolders?.[0]?.uri.path;
    return this.machine ? groupApps(this.machine, folder).map((project) => ({ project })) : [];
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
    result.contextValue = busy || app.off ? "app-waiting" : isActive(app) ? "app-active" : "app-idle";
    result.tooltip = [`${app.key}: ${label}`, app.error, app.command, app.cwd].filter(Boolean).join("\n");
    result.accessibilityInformation = { label: `${nameOf(app.key)}, ${result.description}` };
    result.command = { command: "pmx.logs", title: "Ver o log", arguments: [item] };
    return result;
  }

  dispose(): void {
    this.live.close();
    for (const each of [this.tree, this.changed, ...this.commands, ...this.logs.values()]) each.dispose();
  }

  private show(machine: MachineInfo | undefined): void {
    this.machine = machine;
    this.tree.message = problemOf(machine);
    const bad = machine?.apps.filter((app) => statusOf(app).kind === "bad").length ?? 0;
    this.tree.badge = bad ? { value: bad, tooltip: bad === 1 ? "1 app com problema" : `${bad} apps com problema` } : undefined;
    this.changed.fire();
  }

  private async act(method: LinkAction, item: Item | undefined): Promise<void> {
    if (!item || !("app" in item)) return;
    const { key } = item.app;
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
    const channel = vscode.window.createOutputChannel(`PMX: ${key}`, "log");
    this.logs.set(key, channel);
    const [oldest] = this.logs;
    if (this.logs.size > MAX_OPEN_LOGS && oldest) {
      oldest[1].dispose();
      this.logs.delete(oldest[0]);
    }
    channel.show(true);
    this.live.follow([...this.logs.keys()]);
  }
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

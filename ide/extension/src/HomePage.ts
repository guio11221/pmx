import * as vscode from "vscode";
import type { Accesses } from "./Accesses.ts";
import { openInBrowser } from "./browser.ts";
import { homeSections, isWelcome, type Look } from "./homeSections.ts";
import { log } from "./log.ts";
import type { Click } from "./page.ts";
import { readRecent, type Recent, type RecentEntry } from "./recent.ts";
import { iconOf, mediaOf, webviewHtml, webviewOptions } from "./webview.ts";

const TYPE = "pmx.home";
const GUIDE = "https://github.com/guio11221/pmx/blob/master/docs/guia/ide.md";
/** Os nomes estão também no package.json, que os torna o padrão. */
const THEMES = { dark: "PMX Escuro", light: "PMX Claro" };

interface RecentlyOpened {
  workspaces: Array<{ folderUri?: vscode.Uri; workspace?: { configPath: vscode.Uri } }>;
}

/** A primeira aba de uma janela sem projeto. */
export class HomePage implements vscode.Disposable, vscode.WebviewPanelSerializer {
  private readonly accesses: Accesses;
  private readonly version: string;
  private readonly media: vscode.Uri;
  private readonly owned: vscode.Disposable[];
  private panel: vscode.WebviewPanel | undefined;
  private recent: Recent[] = [];

  constructor(accesses: Accesses, extension: vscode.Uri, version: string) {
    this.accesses = accesses;
    this.version = version;
    this.media = mediaOf(extension);
    this.owned = [
      vscode.window.registerWebviewPanelSerializer(TYPE, this),
      vscode.commands.registerCommand(TYPE, () => this.show()),
      vscode.workspace.onDidChangeConfiguration((e) => (e.affectsConfiguration("workbench.colorTheme") || e.affectsConfiguration("window.autoDetectColorScheme")) && this.refresh()),
    ];
  }

  /** Só em uma janela vazia, e se a pessoa não escolheu nas configurações como a IDE começa. */
  showIfEmpty(): void {
    const chosen = vscode.workspace.getConfiguration("workbench").inspect("startupEditor")?.globalValue;
    const tabs = vscode.window.tabGroups.all.flatMap((group) => group.tabs);
    const isBusy = vscode.workspace.workspaceFolders?.length || vscode.workspace.workspaceFile || vscode.env.remoteName || (tabs.length && !isWelcome(tabs));
    if (isBusy || chosen !== undefined) return;
    this.show();
    if (tabs.length) void vscode.window.tabGroups.close(tabs, true);
  }

  show(): void {
    if (this.panel) return this.panel.reveal();
    this.fill(vscode.window.createWebviewPanel(TYPE, "Início", vscode.ViewColumn.Active, webviewOptions(this.media)));
  }

  async deserializeWebviewPanel(panel: vscode.WebviewPanel): Promise<void> {
    if (this.panel) return panel.dispose();
    panel.webview.options = webviewOptions(this.media);
    this.fill(panel);
  }

  dispose(): void {
    for (const each of [...this.owned, this.panel]) each?.dispose();
  }

  private fill(panel: vscode.WebviewPanel): void {
    this.panel = panel;
    panel.iconPath = iconOf(this.media);
    panel.onDidDispose(() => (this.panel = undefined));
    panel.onDidChangeViewState(() => this.refresh());
    panel.webview.onDidReceiveMessage((click: Click) => void this.act(click).catch((e: Error) => vscode.window.showErrorMessage(e.message)));
    panel.webview.html = webviewHtml(panel.webview, this.media, {});
  }

  private refresh(): void {
    void this.draw().catch((e: Error) => log.warn(`A página inicial não se atualizou: ${e.message}`));
  }

  private async draw(): Promise<void> {
    const { workspaces } = (await vscode.commands.executeCommand<RecentlyOpened>("_workbench.getRecentlyOpened")) ?? { workspaces: [] };
    const entries = workspaces.flatMap(({ folderUri, workspace }): RecentEntry[] => {
      const uri = folderUri ?? workspace?.configPath;
      return uri ? [{ uri: vscode.Uri.from(uri).toString(), authority: uri.authority, path: uri.path }] : [];
    });
    const authorities = [...new Set(entries.map(({ authority }) => authority).filter((name) => name.startsWith("pmx+")))];
    const accesses = (await Promise.all(authorities.map(async (name) => ({ name, access: await this.accesses.get(name) })))).flatMap(({ name, access }) => (access ? [{ name, access }] : []));
    const saved = new Map(accesses.map(({ name, access }) => [name, access.saved]));
    const put = (ended: Set<string>) => {
      this.recent = readRecent(entries, saved, ended);
      const panels = [...new Set([...saved.values()].map(({ panel }) => panel))];
      if (this.panel?.visible) void this.panel.webview.postMessage(homeSections({ version: this.version, panels, recent: this.recent, look: lookNow() }));
    };
    // A lista não espera pelos painéis, que podem estar fora do ar.
    put(new Set());
    const states = await Promise.all(accesses.map(async ({ name, access }) => ({ name, isOpen: await access.isOpen() })));
    const ended = new Set(states.filter(({ isOpen }) => !isOpen).map(({ name }) => name));
    if (ended.size) put(ended);
  }

  private async act({ act, value }: Click): Promise<void> {
    const recent = this.recent.find(({ uri }) => uri === value);
    switch (act) {
      case "ready": return this.refresh();
      case "panel": return openInBrowser(value);
      case "folder": return vscode.commands.executeCommand("workbench.action.files.openFolder");
      case "open":
        if (recent?.panel) return openInBrowser(recent.panel);
        return recent && vscode.commands.executeCommand("vscode.openFolder", vscode.Uri.parse(recent.uri), { forceReuseWindow: true });
      case "forget":
        if (recent) await vscode.commands.executeCommand("vscode.removeFromRecentlyOpened", vscode.Uri.parse(recent.uri));
        return this.refresh();
      case "look": return chooseLook(value as Look);
      case "themes": return vscode.commands.executeCommand("workbench.action.selectTheme");
      case "guide": return openInBrowser(GUIDE);
      case "commands": return vscode.commands.executeCommand("workbench.action.showCommands");
    }
  }
}

function lookNow(): Look {
  if (vscode.workspace.getConfiguration("window").get("autoDetectColorScheme")) return "system";
  const theme = vscode.workspace.getConfiguration("workbench").get<string>("colorTheme");
  return theme === THEMES.dark ? "dark" : theme === THEMES.light ? "light" : "other";
}

async function chooseLook(look: Look): Promise<void> {
  const [workbench, window] = [vscode.workspace.getConfiguration("workbench"), vscode.workspace.getConfiguration("window")];
  const isSystem = look === "system";
  if (isSystem) {
    // Quem já tinha escolhido outros temas para o claro e o escuro também quer os do PMX agora.
    await workbench.update("preferredDarkColorTheme", undefined, vscode.ConfigurationTarget.Global);
    await workbench.update("preferredLightColorTheme", undefined, vscode.ConfigurationTarget.Global);
  }
  await window.update("autoDetectColorScheme", isSystem || undefined, vscode.ConfigurationTarget.Global);
  if (look === "dark" || look === "light") await workbench.update("colorTheme", THEMES[look], vscode.ConfigurationTarget.Global);
}

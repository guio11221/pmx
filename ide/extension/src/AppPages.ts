import * as vscode from "vscode";
import type { AppControls } from "./AppControls.ts";
import { BUSY } from "./AppControls.ts";
import { appSections } from "./appPage.ts";
import type { Click } from "./page.ts";
import type { Server } from "./Server.ts";
import { appPath } from "./shared/paths.ts";
import type { IssuesView } from "./views/IssuesView.ts";
import { iconOf, mediaOf, webviewHtml, webviewOptions } from "./webview.ts";

const TYPE = "pmx.app";

/** A página de cada app, em uma aba do editor. */
export class AppPages implements vscode.Disposable, vscode.WebviewPanelSerializer {
  private readonly server: Server;
  private readonly controls: AppControls;
  private readonly issues: IssuesView;
  private readonly media: vscode.Uri;
  private readonly open = new Map<string, vscode.WebviewPanel>();
  private readonly owned: vscode.Disposable[];

  constructor(server: Server, controls: AppControls, issues: IssuesView, extension: vscode.Uri) {
    this.server = server;
    this.controls = controls;
    this.issues = issues;
    this.media = mediaOf(extension);
    const refresh = () => this.open.forEach((panel, key) => this.draw(panel, key));
    this.owned = [
      server.onDidChange(refresh),
      controls.onDidChange(refresh),
      vscode.window.registerWebviewPanelSerializer(TYPE, this),
      vscode.commands.registerCommand(TYPE, (row?: { key?: string }) => row?.key && this.show(row.key)),
    ];
  }

  show(key: string): void {
    const open = this.open.get(key);
    if (open) return open.reveal();
    this.fill(vscode.window.createWebviewPanel(TYPE, key, vscode.ViewColumn.Active, webviewOptions(this.media)), key);
  }

  /** A janela reabriu com a página nela. */
  async deserializeWebviewPanel(panel: vscode.WebviewPanel, state: unknown): Promise<void> {
    const key = (state as { key?: unknown } | undefined)?.key;
    if (typeof key !== "string" || this.open.has(key)) return panel.dispose();
    panel.webview.options = webviewOptions(this.media);
    this.fill(panel, key);
  }

  dispose(): void {
    for (const each of [...this.owned, ...this.open.values()]) each.dispose();
  }

  private fill(panel: vscode.WebviewPanel, key: string): void {
    this.open.set(key, panel);
    panel.iconPath = iconOf(this.media);
    panel.onDidDispose(() => this.open.delete(key));
    panel.onDidChangeViewState(() => this.draw(panel, key));
    panel.webview.onDidReceiveMessage((click: Click) => void this.act(panel, key, click).catch((e: Error) => vscode.window.showErrorMessage(e.message)));
    panel.webview.html = webviewHtml(panel.webview, this.media, { key });
  }

  private draw(panel: vscode.WebviewPanel, key: string): void {
    // Uma aba escondida não guarda nada: ao voltar, ela carrega de novo e pede tudo.
    if (!panel.visible) return;
    const { machine, issues, problem } = this.server;
    const busy = this.controls.busy.get(key);
    void panel.webview.postMessage(appSections({ key, machine, issues, ...(busy && { busy: BUSY[busy] }), ...(problem && { problem }) }));
  }

  private async act(panel: vscode.WebviewPanel, key: string, { act, value }: Click): Promise<void> {
    const issue = this.server.issues.find(({ id }) => id === value);
    switch (act) {
      case "ready": return this.draw(panel, key);
      case "start":
      case "stop":
      case "restart": return this.controls.run(act, [key]);
      case "log": return this.controls.openLog(key);
      case "site": return this.controls.openSite(key);
      case "panel": return this.server.machine && this.server.openPanel(appPath(this.server.machine.id, key));
      case "issue": return issue && this.issues.open(issue);
      case "resolve": return issue && this.server.setIssue(issue.id, "resolved");
      case "run": return this.runAction(key, value);
    }
  }

  /** Uma ação que o próprio app registrou, com pmx.action. */
  private async runAction(key: string, name: string): Promise<void> {
    const { errors, output } = await vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title: `${key}: ${name}` }, () => this.server.ask({ type: "run", key, run: { type: "action", name } }));
    if (errors.length) throw new Error(errors.join("\n"));
    void vscode.window.showInformationMessage(`${name}: ${output || "pronto"}`);
  }
}

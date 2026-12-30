import * as vscode from "vscode";
import type { Server } from "./Server.ts";
import { statusOf } from "./shared/appStatus.ts";
import { plural } from "./shared/format.ts";

/** Ao lado do nome do servidor, nesta ordem. O Git e os outros vêm depois. */
const FIRST = 1000;

/** A situação do projeto na barra de baixo, à vista com qualquer aba aberta. */
export class StatusBar implements vscode.Disposable {
  private readonly server: Server;
  private readonly items: vscode.StatusBarItem[] = [];
  private readonly listening: vscode.Disposable;

  constructor(server: Server) {
    this.server = server;
    const project = this.add("project", "Projeto", "pmx.switchProject");
    const apps = this.add("apps", "Apps", "pmx.apps.focus");
    const issues = this.add("issues", "Erros", "pmx.issues.focus");
    const commits = this.add("commits", "Commits novos", "pmx.sync");
    this.listening = server.onDidChange(() => {
      this.showProject(project);
      this.showApps(apps);
      this.showIssues(issues);
      this.showCommits(commits);
    });
  }

  dispose(): void {
    for (const each of [this.listening, ...this.items]) each.dispose();
  }

  private add(id: string, name: string, command: string): vscode.StatusBarItem {
    const item = vscode.window.createStatusBarItem(`pmx.${id}`, vscode.StatusBarAlignment.Left, FIRST - this.items.length);
    item.name = `PMX: ${name}`;
    item.command = command;
    this.items.push(item);
    return item;
  }

  private showProject(item: vscode.StatusBarItem): void {
    const name = this.server.project?.name ?? vscode.workspace.name?.replace(/ \[.*\]$/, "");
    set(item, name && `$(arrow-swap) ${name}`, "Trocar de projeto");
  }

  private showApps(item: vscode.StatusBarItem): void {
    const { machine, problem } = this.server;
    const own = machine?.apps.filter(({ key }) => this.server.isHere(key)) ?? [];
    const running = own.filter((app) => !app.off && app.status === "online").length;
    const bad = own.filter((app) => statusOf(app).kind === "bad");
    if (problem) set(item, "$(debug-disconnect) sem notícias", problem);
    else set(item, own.length ? `$(${bad.length ? "error" : "pulse"}) ${running} de ${plural(own.length, "app", "apps")}` : undefined, bad.length ? `Com problema: ${bad.map(({ key }) => key).join(", ")}` : "Os apps deste projeto");
    item.backgroundColor = !problem && bad.length ? new vscode.ThemeColor("statusBarItem.errorBackground") : undefined;
  }

  private showIssues(item: vscode.StatusBarItem): void {
    const { length } = this.server.ownIssues;
    set(item, length ? `$(bug) ${plural(length, "erro", "erros")}` : undefined, "Erros em aberto no painel");
  }

  private showCommits(item: vscode.StatusBarItem): void {
    // Uma versão que a pessoa tirou de propósito não é novidade.
    const behind = this.server.repos.reduce((sum, repo) => sum + (repo.release?.held ? 0 : repo.behind), 0);
    set(item, behind ? `$(cloud-download) ${plural(behind, "commit novo", "commits novos")}` : undefined, "Sincronizar com o repositório");
  }
}

function set(item: vscode.StatusBarItem, text: string | undefined, tooltip: string): void {
  if (!text) return item.hide();
  item.text = text;
  item.tooltip = tooltip;
  item.show();
}

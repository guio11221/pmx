import * as vscode from "vscode";
import { AppControls } from "./AppControls.ts";
import { AppPages } from "./AppPages.ts";
import { CrashNotices } from "./CrashNotices.ts";
import { RepoSync } from "./RepoSync.ts";
import type { Server } from "./Server.ts";
import { projectPath } from "./shared/paths.ts";
import { StatusBar } from "./StatusBar.ts";
import { AppsView } from "./views/AppsView.ts";
import { DatabasesView } from "./views/DatabasesView.ts";
import { IssuesView } from "./views/IssuesView.ts";
import { ProjectView } from "./views/ProjectView.ts";
import { ServerView } from "./views/ServerView.ts";
import type { Row } from "./views/Tree.ts";

/** Tudo o que a janela mostra sobre o servidor dela. */
export function openWorkbench(server: Server, extension: vscode.Uri): vscode.Disposable[] {
  const controls = new AppControls(server);
  const sync = new RepoSync(server);
  const issues = new IssuesView(server, controls);
  // As listas sem nada para mostrar saem da aba. O package.json usa estes nomes.
  const choose = () => {
    const { machine, project, repos } = server;
    const facts = { isReady: machine !== undefined, isOnline: machine?.system !== undefined, isProject: project !== undefined || repos.length > 0 };
    for (const [name, value] of Object.entries(facts)) void vscode.commands.executeCommand("setContext", `pmx.${name}`, value);
  };
  return [
    server,
    server.onDidChange(choose),
    controls,
    sync,
    issues,
    new ProjectView(server, controls, sync),
    new AppsView(server, controls),
    new DatabasesView(server),
    new ServerView(server),
    new AppPages(server, controls, issues, extension),
    new CrashNotices(server, controls),
    new StatusBar(server),
    vscode.commands.registerCommand("pmx.panel", () => server.openPanel(server.machine && server.project ? projectPath(server.machine.id, server.project.name) : "/")),
    vscode.commands.registerCommand("pmx.inPanel", (row?: Row) => row?.inPanel && server.openPanel(row.inPanel)),
  ];
}

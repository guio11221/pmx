import type { LinkAction } from "../../../../src/shared/link.ts";
import type { PanelApp } from "../../../../web/shared/api.ts";
import { BUSY, type AppControls } from "../AppControls.ts";
import { describeApp, nameOf, type Project } from "../apps.ts";
import type { Server } from "../Server.ts";
import { isActive, statusOf } from "../shared/appStatus.ts";
import { appPath, projectPath } from "../shared/paths.ts";
import { iconOf, SPIN, Tree, type Row } from "./Tree.ts";

interface AppRow extends Row {
  key?: string;
}

/** Os apps do servidor, com o projeto da janela primeiro. */
export class AppsView extends Tree<AppRow> {
  private readonly server: Server;
  private readonly controls: AppControls;

  constructor(server: Server, controls: AppControls) {
    super("pmx.apps", [server.onDidChange, controls.onDidChange]);
    this.server = server;
    this.controls = controls;
    const act = (method: LinkAction) => this.command(`pmx.${method}`, (row) => row?.key && controls.run(method, [row.key]));
    act("start");
    act("stop");
    act("restart");
    this.command("pmx.logs", (row) => row?.key && controls.openLog(row.key));
    this.command("pmx.site", (row) => row?.key && controls.openSite(row.key));
    this.decorate();
  }

  protected rows(): AppRow[] {
    const { projects } = this.server;
    return projects.map((project) => this.projectRow(project, projects.length === 1));
  }

  protected override decorate(): void {
    const { machine, problem } = this.server;
    this.view.message = problem ?? (machine?.apps.length ? undefined : "Nenhum app neste servidor.");
    const bad = machine?.apps.filter((app) => statusOf(app).kind === "bad").length ?? 0;
    this.view.badge = bad ? { value: bad, tooltip: bad === 1 ? "1 app com problema" : `${bad} apps com problema` } : undefined;
  }

  private projectRow({ name, apps, isOpen }: Project, isOnly: boolean): AppRow {
    const running = apps.filter((app) => !app.off && app.status === "online").length;
    return { id: `project:${name}`, label: name, description: `${running} de ${apps.length} rodando`, contextValue: "project", inPanel: projectPath(this.server.machine!.id, name), isOpen: isOpen || isOnly, rows: apps.map((app) => this.appRow(app)) };
  }

  private appRow(app: PanelApp): AppRow {
    const { key } = app;
    const busy = this.controls.busy.get(key);
    const { kind, label } = statusOf(app);
    return {
      id: `app:${key}`,
      key,
      label: nameOf(key),
      description: busy ? `${BUSY[busy]}…` : describeApp(app),
      iconPath: busy ? SPIN : iconOf(kind),
      contextValue: busy || app.off ? "app-waiting" : isActive(app) ? (app.ports.length ? "app-active-site" : "app-active") : "app-idle",
      tooltip: [`${key}: ${label}`, app.error, app.command, app.cwd].filter(Boolean).join("\n"),
      click: "pmx.app",
      inPanel: appPath(this.server.machine!.id, key),
    };
  }
}

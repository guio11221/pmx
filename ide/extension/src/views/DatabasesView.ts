import * as vscode from "vscode";
import type { LinkDatabase } from "../../../../src/shared/link.ts";
import type { Server } from "../Server.ts";
import { backupState, describeJob, describeResult } from "../shared/databases.ts";
import { bytes, dateTime } from "../shared/format.ts";
import { databasePath } from "../shared/paths.ts";
import { SPIN, Tree, type Row } from "./Tree.ts";

interface DatabaseRow extends Row {
  db: LinkDatabase;
}

const COLORS = { good: "testing.iconPassed", wait: "charts.yellow", bad: "testing.iconFailed" };

/** Os bancos que os apps da janela usam, e há quanto tempo cada um tem uma cópia. */
export class DatabasesView extends Tree<DatabaseRow> {
  private readonly server: Server;
  /** Os backups pedidos por aqui, com a hora do resultado anterior. */
  private readonly asked = new Map<string, number | undefined>();

  constructor(server: Server) {
    super("pmx.databases", [server.onDidChange]);
    this.server = server;
    this.command("pmx.backup", (row) => row && this.backup(row.db));
    this.decorate();
  }

  protected rows(): DatabaseRow[] {
    const { machine } = this.server;
    return this.databases().map((db) => {
      const { id, name, host, port, job, problem, apps, bytes: size, backups } = db;
      const state = backupState(db, machine!.now);
      return {
        id: `db:${id}`,
        db,
        label: name,
        description: job ? `${describeJob(job)}…` : (problem ?? (backups.length ? `backup ${state.text}` : state.text).toLowerCase()),
        iconPath: job ? SPIN : new vscode.ThemeIcon("database", new vscode.ThemeColor(COLORS[problem ? "bad" : state.kind])),
        inPanel: databasePath(machine!.id, id),
        contextValue: job ? "database-busy" : "database",
        tooltip: [`${name} em ${host}:${port}`, problem, size !== undefined && `Tamanho: ${bytes(size)}`, `Usado por: ${apps.join(", ")}`, backups[0] && `Última cópia: ${dateTime(backups[0].at)}, ${bytes(backups[0].bytes)}`].filter(Boolean).join("\n"),
      };
    });
  }

  protected override decorate(): void {
    void vscode.commands.executeCommand("setContext", "pmx.hasDatabases", this.databases().length > 0);
    for (const { id, name, last, job } of this.databases()) {
      if (!this.asked.has(id) || job || !last || last.at === this.asked.get(id)) continue;
      this.asked.delete(id);
      const text = `${name}: ${describeResult(last)}`;
      void (last.problem ? vscode.window.showErrorMessage(text) : vscode.window.showInformationMessage(text));
    }
  }

  private databases(): LinkDatabase[] {
    return this.server.machine?.databases.filter(({ apps }) => apps.some((key) => this.server.isHere(key))) ?? [];
  }

  private async backup({ id, last }: LinkDatabase): Promise<void> {
    this.asked.set(id, last?.at);
    const { errors } = await this.server.ask({ type: "database", request: { type: "backup", id } });
    if (!errors.length) return;
    this.asked.delete(id);
    void vscode.window.showErrorMessage(errors.join("\n"));
  }
}

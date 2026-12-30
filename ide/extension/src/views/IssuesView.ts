import * as vscode from "vscode";
import type { IssueDetail, IssueInfo, IssueStatus } from "../../../../web/shared/api.ts";
import type { AppControls } from "../AppControls.ts";
import { ISSUE_SCHEME } from "../CodeLinks.ts";
import { ownPlace } from "../codePlaces.ts";
import { describeIssue, issueText } from "../issues.ts";
import type { Server } from "../Server.ts";
import { dateTime } from "../shared/format.ts";
import { issuePath } from "../shared/paths.ts";
import { orTell, Tree, type Row } from "./Tree.ts";

interface IssueRow extends Row {
  issue?: IssueInfo;
}

/** Os erros em aberto no painel, dos apps do projeto da janela. */
export class IssuesView extends Tree<IssueRow> implements vscode.TextDocumentContentProvider {
  private readonly server: Server;
  private readonly controls: AppControls;

  constructor(server: Server, controls: AppControls) {
    super("pmx.issues", [server.onDidChange]);
    this.server = server;
    this.controls = controls;
    this.owned.push(vscode.workspace.registerTextDocumentContentProvider(ISSUE_SCHEME, this));
    const set = (command: string, status: IssueStatus) => this.command(command, (row) => row?.issue && orTell(server.setIssue(row.issue.id, status)));
    set("pmx.issueResolve", "resolved");
    set("pmx.issueIgnore", "ignored");
    this.command("pmx.issueOpen", (row) => row?.issue && orTell(this.open(row.issue)));
    this.command("pmx.issueDetails", (row) => row?.issue && orTell(this.showDetails(row.issue)));
    this.decorate();
  }

  protected rows(): IssueRow[] {
    return this.server.ownIssues.map((issue) => ({
      id: `issue:${issue.id}`,
      issue,
      label: issue.title,
      description: describeIssue(issue, this.server.cwdOf(issue.key)),
      iconPath: new vscode.ThemeIcon(issue.kind === "crash" ? "flame" : "bug", new vscode.ThemeColor("testing.iconFailed")),
      contextValue: "issue",
      tooltip: `${issue.title}\n${describeIssue(issue, this.server.cwdOf(issue.key))}\nÚltima vez: ${dateTime(issue.lastSeenAt)}`,
      click: "pmx.issueOpen",
      inPanel: issuePath(issue.id),
    }));
  }

  protected override decorate(): void {
    const { length } = this.server.ownIssues;
    this.view.description = length ? String(length) : "";
    this.view.message = length ? undefined : this.server.hasIssues ? "Nenhum erro em aberto." : "Buscando os erros…";
  }

  /** Vai à linha do erro ou, se ele não cita uma do projeto, aos detalhes. */
  async open(issue: IssueInfo): Promise<void> {
    const cwd = this.server.cwdOf(issue.key);
    const place = ownPlace(issue.source ?? "", cwd) ?? ownPlace((await this.read(issue.id)).stack, cwd);
    if (place) await this.controls.showCode(place, issue.key);
    else await this.showDetails(issue);
  }

  async provideTextDocumentContent({ query }: vscode.Uri): Promise<string> {
    return issueText(await this.read(new URLSearchParams(query).get("id") ?? ""));
  }

  private read(id: string): Promise<IssueDetail> {
    return this.server.panel("GET", `/api/issues/${encodeURIComponent(id)}`);
  }

  private async showDetails({ id, key, title }: IssueInfo): Promise<void> {
    // O nome da aba é o fim do caminho.
    const name = title.replace(/[\\/]+/g, " ").slice(0, 60);
    const uri = vscode.Uri.from({ scheme: ISSUE_SCHEME, path: `/${name}`, query: new URLSearchParams({ app: key, id }).toString() });
    const document = await vscode.workspace.openTextDocument(uri);
    await vscode.languages.setTextDocumentLanguage(document, "log");
    this.controls.refreshLinks();
    await vscode.window.showTextDocument(document, { preview: true });
  }
}

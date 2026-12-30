import * as vscode from "vscode";
import type { LinkCommit, LinkRepo } from "../../../../src/shared/link.ts";
import type { AppControls } from "../AppControls.ts";
import { projectOf } from "../apps.ts";
import { uriOf } from "../CodeLinks.ts";
import type { RepoSync } from "../RepoSync.ts";
import type { Server } from "../Server.ts";
import { isActive } from "../shared/appStatus.ts";
import { ago, plural } from "../shared/format.ts";
import { projectPath } from "../shared/paths.ts";
import { canUndo, describeRepo, releaseOf, siteOf, stateOf, type RepoState } from "../shared/repos.ts";
import { orTell, SPIN, Tree, type Row } from "./Tree.ts";

interface ProjectRow extends Row {
  root?: string;
  uri?: vscode.Uri;
}
interface EnvFile {
  uri: vscode.Uri;
  name: string;
  folder: string;
}

const ENV = /^\.env($|\.)/;
const SYNC_ICONS: Partial<Record<RepoState, [icon: string, color?: string]>> = {
  behind: ["cloud-download", "charts.yellow"],
  held: ["cloud-download"],
  ahead: ["cloud-upload"],
  unfinished: ["warning", "charts.yellow"],
  diverged: ["warning", "charts.yellow"],
  login: ["key", "charts.yellow"],
  worse: ["error", "testing.iconFailed"],
  blocked: ["error", "testing.iconFailed"],
  watching: ["eye"],
};

/** O projeto da janela: o repositório, para baixar e enviar commits, e os arquivos de configuração. */
export class ProjectView extends Tree<ProjectRow> {
  private readonly server: Server;
  private readonly controls: AppControls;
  private envs: EnvFile[] = [];
  /** As pastas em que os .env acima foram procurados. */
  private searched = "";

  constructor(server: Server, controls: AppControls, sync: RepoSync) {
    super("pmx.project", [server.onDidChange]);
    this.server = server;
    this.controls = controls;
    const files = vscode.workspace.createFileSystemWatcher("**/.env*", false, true, false);
    this.owned.push(
      files,
      files.onDidCreate(() => this.findEnvs(true)),
      files.onDidDelete(() => this.findEnvs(true)),
      vscode.workspace.onDidSaveTextDocument((document) => void this.offerRestart(document.uri)),
    );
    // Sem a linha, veio do F1: vale o projeto da janela.
    this.command("pmx.sync", async (row) => {
      const root = row?.root ?? (await this.chooseRepo());
      if (root) orTell(sync.open(root));
    });
    this.command("pmx.undo", (row) => row?.root && orTell(sync.undo(row.root)));
    this.command("pmx.openFile", (row) => row?.uri && vscode.commands.executeCommand("vscode.open", row.uri));
    this.command("pmx.createEnv", (row) => row?.uri && orTell(this.createEnv(row.uri)));
    this.decorate();
  }

  protected rows(): ProjectRow[] {
    return [...this.server.repos.map((repo) => this.repoRow(repo)), ...this.envRows()];
  }

  protected override decorate(): void {
    this.view.title = this.server.project ? `Projeto ${this.server.project.name}` : "Projeto";
    void this.findEnvs();
  }

  private repoRow(repo: LinkRepo): ProjectRow {
    const { root, branch, incoming, outgoing, behind, ahead } = repo;
    const release = releaseOf({ machine: this.server.machine!, repo });
    const state = stateOf(repo, release);
    const [icon, color] = SYNC_ICONS[state] ?? ["git-branch"];
    return {
      id: `repo:${root}`,
      root,
      label: branch || "Repositório",
      description: describeRepo(repo, release),
      iconPath: state === "syncing" || state === "checking" ? SPIN : new vscode.ThemeIcon(icon, color ? new vscode.ThemeColor(color) : undefined),
      contextValue: `repo${state === "syncing" ? "-busy" : canUndo(repo) ? "-undo" : ""}`,
      tooltip: [repo.url, root, describeRepo(repo, release), repo.checkedAt && `Conferido ${ago(repo.checkedAt)}`].filter(Boolean).join("\n"),
      click: "pmx.sync",
      inPanel: projectPath(this.server.machine!.id, projectOf(repo.apps[0]!)),
      rows: [...commitRows(`Novos no ${siteOf(repo)}`, incoming, behind, root), ...commitRows("Só neste servidor", outgoing, ahead, root)],
    };
  }

  private envRows(): ProjectRow[] {
    const { machine, project } = this.server;
    const top = vscode.workspace.workspaceFolders?.[0]?.uri;
    const place = (folder: string) => (top && folder.startsWith(`${top.path}/`) ? folder.slice(top.path.length + 1) : "");
    const rows = this.envs.map(({ uri, name, folder }): ProjectRow => ({ id: `env:${uri.path}`, uri, label: name, description: place(folder), iconPath: new vscode.ThemeIcon("gear"), tooltip: uri.path, click: "pmx.openFile", ...(machine && project && { contextValue: "env", inPanel: projectPath(machine.id, project.name, "env") }) }));
    if (rows.length || !top || !this.searched) return rows;
    const uri = vscode.Uri.joinPath(top, ".env");
    return [{ id: "env:new", uri, label: "Criar .env", iconPath: new vscode.ThemeIcon("add"), tooltip: "As variáveis de ambiente do projeto", click: "pmx.createEnv" }];
  }

  /** Onde os apps da janela rodam, sem repetir. */
  private folders(): string[] {
    return [...new Set(this.server.project?.apps.flatMap(({ cwd }) => cwd ?? []))].sort();
  }

  private async findEnvs(again = false): Promise<void> {
    const folders = this.folders();
    const wanted = folders.join("\n");
    if (!wanted || (!again && wanted === this.searched)) return;
    this.searched = wanted;
    const found = await Promise.all(folders.map(async (path) => {
      const folder = uriOf(this.server.authority, path);
      const entries = await vscode.workspace.fs.readDirectory(folder).then((all) => all, () => []);
      return entries.filter(([name, type]) => type & vscode.FileType.File && ENV.test(name)).map(([name]) => ({ uri: vscode.Uri.joinPath(folder, name), name, folder: folder.path }));
    }));
    // Outra procura, mais nova, já respondeu ou vai responder.
    if (this.searched !== wanted) return;
    this.envs = found.flat();
    this.refresh();
  }

  private async createEnv(uri: vscode.Uri): Promise<void> {
    // Entre a lista e o clique, alguém pode tê-lo criado.
    if (!(await vscode.workspace.fs.stat(uri).then(() => true, () => false))) await vscode.workspace.fs.writeFile(uri, new Uint8Array());
    await vscode.window.showTextDocument(uri);
    await this.findEnvs(true);
  }

  /** Um app só lê o .env ao iniciar. */
  private async offerRestart({ path }: vscode.Uri): Promise<void> {
    const cut = path.lastIndexOf("/");
    if (!ENV.test(path.slice(cut + 1)) || /example|sample/.test(path.slice(cut + 1))) return;
    const same = (cwd: string) => uriOf(this.server.authority, cwd).path.toLowerCase() === path.slice(0, cut).toLowerCase();
    const apps = this.server.project?.apps.filter((app) => app.cwd && same(app.cwd) && !app.off && isActive(app)).map(({ key }) => key) ?? [];
    if (!apps.length) return;
    const answer = await vscode.window.showInformationMessage(`${apps.join(", ")} só ${apps.length === 1 ? "usa" : "usam"} a mudança no .env depois de reiniciar.`, "Reiniciar agora");
    if (answer) await this.controls.run("restart", apps);
  }

  private async chooseRepo(): Promise<string | undefined> {
    const { repos } = this.server;
    if (!repos.length) void vscode.window.showInformationMessage("Nenhum app desta janela está em uma pasta ligada a um repositório remoto.");
    if (repos.length < 2) return repos[0]?.root;
    return (await vscode.window.showQuickPick(repos.map(({ root, branch }) => ({ label: root, description: branch })), { title: "Sincronizar qual pasta?" }))?.label;
  }
}

function commitRows(title: string, commits: LinkCommit[], total: number, root: string): ProjectRow[] {
  if (!commits.length) return [];
  const rows = commits.map(({ id, title: label, author, at }): ProjectRow => ({ id: `commit:${root}:${id}`, label, description: `${author}, ${ago(at)}`, iconPath: new vscode.ThemeIcon("git-commit"), tooltip: `${id}\n${label}` }));
  if (total > commits.length) rows.push({ id: `more:${root}:${title}`, label: `e mais ${plural(total - commits.length, "anterior", "anteriores")}` });
  return [{ id: `commits:${root}:${title}`, label: title, description: String(total), rows, isOpen: true }];
}

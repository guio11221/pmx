import * as vscode from "vscode";
import type { LinkRepo, RepoQuestion, RepoRequest, RepoSync as Progress, SyncOptions } from "../../../src/shared/link.ts";
import { uriOf } from "./CodeLinks.ts";
import type { Server } from "./Server.ts";
import { plural } from "./shared/format.ts";
import { defaultOptions, describeRepo, releaseOf, repoName, siteOf, stateOf } from "./shared/repos.ts";

/** Em quanto tempo o servidor manda a situação nova depois de conferir. */
const NEWS_MS = 5000;

type Choice = vscode.QuickPickItem & { option: keyof SyncOptions };

/** Sincroniza um repositório do servidor, com as mesmas etapas e perguntas do painel. */
export class RepoSync implements vscode.Disposable {
  private readonly server: Server;
  private readonly output = vscode.window.createOutputChannel("PMX: sincronização");
  /** As pastas que esta janela já acompanha. */
  private readonly following = new Set<string>();

  constructor(server: Server) {
    this.server = server;
  }

  dispose(): void {
    this.output.dispose();
  }

  /** Leva o repositório ao próximo passo, seja qual for a situação dele. */
  async open(root: string): Promise<void> {
    if (this.following.has(root)) return this.output.show(true);
    let repo = this.repo(root);
    if (!repo) return;
    let state = this.stateOf(repo);
    if (state === "syncing") return void (await this.follow(root, repo.sync!.startedAt));
    if (state === "login") {
      if (!(await this.start(root, { type: "connect" }))) return;
    } else if (state === "synced" || state === "watching" || state === "checking") {
      await vscode.window.withProgress({ location: { viewId: "pmx.project" } }, () => this.check(root));
    }
    repo = this.repo(root);
    if (!repo) return;
    state = this.stateOf(repo);
    const text = `${repoName(repo)}: ${this.describe(repo)}.`;
    if (state === "unfinished" && repo.release?.undoneAt !== undefined) return this.undo(root);
    if (state === "diverged") return this.sendToTerminal(repo, `${text} Juntar os dois lados exige escolhas, então faça no terminal, com git pull.`);
    if (state === "blocked") return this.sendToTerminal(repo, text);
    if (!repo.behind && !repo.ahead && !repo.unfinished) return void vscode.window.showInformationMessage(text);
    const options = await this.choose(repo);
    if (options && (await saveFiles())) await this.start(root, { type: "sync", options });
  }

  /** Volta à versão de antes da última atualização. */
  async undo(root: string): Promise<void> {
    const repo = this.repo(root);
    if (!repo?.release) return;
    const { from } = repo.release;
    const detail = [
      `O código volta para "${from.title}", com as mesmas etapas da atualização, e os apps reiniciam.`,
      "O banco de dados não volta. Se a atualização mudou tabelas, confira antes se a versão anterior ainda funciona com elas.",
      ...(repo.changed ? [`${plural(repo.changed, "arquivo alterado", "arquivos alterados")} sem commit: se atrapalhar a volta, ela para sem mudar nada.`] : []),
    ].join("\n\n");
    const answer = await vscode.window.showWarningMessage(`Voltar ${repoName(repo)} para a versão ${from.id}?`, { modal: true, detail }, "Voltar");
    if (answer && (await saveFiles())) await this.start(root, { type: "undo", stash: false });
  }

  private repo(root: string): LinkRepo | undefined {
    return this.server.machine?.repos.find((repo) => repo.root === root);
  }

  private stateOf(repo: LinkRepo) {
    return stateOf(repo, releaseOf({ machine: this.server.machine!, repo }));
  }

  private describe(repo: LinkRepo): string {
    return describeRepo(repo, releaseOf({ machine: this.server.machine!, repo }));
  }

  private async ask(root: string, request: RepoRequest): Promise<string[]> {
    return (await this.server.ask({ type: "repo", root, request })).errors;
  }

  /** Compara agora com o repositório remoto. A resposta chega antes da notícia com o resultado. */
  private async check(root: string): Promise<void> {
    const before = this.repo(root)?.checkedAt;
    const errors = await this.ask(root, { type: "check" });
    if (errors.length) throw new Error(errors.join("\n"));
    if (this.repo(root)?.checkedAt !== before) return;
    await new Promise<void>((resolve) => {
      const done = () => {
        clearTimeout(timer);
        listening.dispose();
        resolve();
      };
      const timer = setTimeout(done, NEWS_MS);
      const listening = this.server.onDidChange(() => this.repo(root)?.checkedAt !== before && done());
    });
  }

  /** A pessoa confere o que vai ser feito, com o de costume já marcado. */
  private async choose(repo: LinkRepo): Promise<SyncOptions | undefined> {
    const usual = defaultOptions({ machine: this.server.machine!, repo });
    const updates = repo.behind > 0 || repo.unfinished;
    const choices: Choice[] = [
      ...(repo.behind > 0 && repo.changed > 0 ? [{ option: "stash" as const, label: `Guardar antes ${plural(repo.changed, "arquivo alterado", "arquivos alterados")}`, detail: "Tira do caminho com git stash. Para trazer de volta, rode git stash pop no terminal." }] : []),
      ...(repo.ahead > 0 && !repo.behind ? [{ option: "push" as const, label: "Enviar os commits deste servidor", detail: `Eles passam a aparecer no ${siteOf(repo)} para todos do repositório.` }] : []),
      ...(updates ? [
        { option: "install" as const, label: "Instalar as dependências", detail: "Só roda se elas mudaram." },
        { option: "build" as const, label: "Compilar", detail: "Roda o script build, se o projeto tiver um. Se falhar, os apps não são reiniciados." },
        { option: "restart" as const, label: "Reiniciar os apps", detail: "Só os que estão rodando. Eles ficam fora do ar por alguns segundos." },
      ] : []),
    ].map((choice) => ({ ...choice, picked: usual[choice.option] }));
    const chosen = await vscode.window.showQuickPick(choices, { canPickMany: true, title: `Sincronizar ${repoName(repo)}: ${this.describe(repo)}`, placeHolder: "Confira as etapas e aperte Enter", ignoreFocusOut: true });
    if (!chosen || (!updates && !chosen.length)) return;
    const has = (option: keyof SyncOptions) => chosen.some((choice) => choice.option === option);
    return { stash: has("stash"), push: has("push"), install: has("install"), build: has("build"), restart: has("restart") };
  }

  /** Começa e acompanha até o fim. Diz se deu certo. */
  private async start(root: string, request: RepoRequest): Promise<boolean> {
    const before = this.repo(root)?.sync?.startedAt;
    const errors = await this.ask(root, request);
    if (errors.length) throw new Error(errors.join("\n"));
    return this.follow(root, undefined, before);
  }

  /** Acompanha uma sincronização: esta ou, sem saber qual, a primeira depois de `before`. */
  private async follow(root: string, startedAt?: number, before?: number): Promise<boolean> {
    this.following.add(root);
    const first = this.repo(root);
    const name = first ? repoName(first) : root;
    let end: Progress;
    try {
      end = await vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title: `Sincronizando ${name}` }, (progress) => this.watch(root, (sync) => (startedAt ? sync.startedAt === startedAt : sync.startedAt !== before), progress));
    } finally {
      this.following.delete(root);
    }
    if (end.problem) {
      const answer = await vscode.window.showErrorMessage(`${name}: ${end.problem.text}`, "Ver o que aconteceu");
      if (answer) this.output.show(true);
    } else if (!end.fetchOnly) void vscode.window.showInformationMessage(end.undo ? `${name} está na versão anterior.` : `${name} está em dia com o repositório.`);
    return !end.problem;
  }

  private watch(root: string, isIt: (sync: Progress) => boolean, progress: vscode.Progress<{ message: string }>): Promise<Progress> {
    return new Promise((resolve) => {
      let answered: string | undefined;
      const check = () => {
        const sync = this.repo(root)?.sync;
        // Sem o servidor no painel, o comando continua nele, e a situação chega quando ele voltar.
        if (!sync) return void (this.server.problem && progress.report({ message: this.server.problem }));
        if (!isIt(sync)) return;
        this.output.replace(sync.steps.filter(({ status }) => status !== "waiting" && status !== "skipped").map(({ command, output }) => `$ ${command}\n${output}`).join("\n\n"));
        const step = sync.steps.find(({ status }) => status === "running");
        progress.report({ message: sync.question ? "O Git está esperando uma resposta sua" : (step?.title ?? "") });
        if (sync.question && sync.question.id !== answered) {
          answered = sync.question.id;
          void this.answer(root, sync.question);
        }
        if (sync.finishedAt === undefined) return;
        listening.dispose();
        resolve(sync);
      };
      const listening = this.server.onDidChange(check);
      check();
    });
  }

  /** O que o Git perguntaria em um terminal. A resposta não passa pelo registro da IDE. */
  private async answer(root: string, { id, text, secret }: RepoQuestion): Promise<void> {
    const value = await vscode.window.showInputBox({ title: "O Git perguntou, no servidor", prompt: text, password: secret, ignoreFocusOut: true });
    if (value === undefined) return void (await this.ask(root, { type: "cancel" }));
    const keep = "Guardar neste servidor";
    const remember = (await vscode.window.showQuickPick(["Usar só agora", keep], { title: "Guardar a resposta para as próximas vezes?", ignoreFocusOut: true })) === keep;
    const errors = await this.ask(root, { type: "answer", id, value, remember });
    if (errors.length) void vscode.window.showErrorMessage(errors.join("\n"));
  }

  private async sendToTerminal({ root }: LinkRepo, text: string): Promise<void> {
    const answer = await vscode.window.showWarningMessage(text, "Abrir o terminal");
    if (answer) vscode.window.createTerminal({ name: "git", cwd: uriOf(this.server.authority, root) }).show();
  }
}

/** O que está só na tela ficaria por cima do que a sincronização trouxer. */
async function saveFiles(): Promise<boolean> {
  const unsaved = vscode.workspace.textDocuments.filter((document) => document.isDirty && !document.isUntitled);
  if (!unsaved.length) return true;
  const answer = await vscode.window.showWarningMessage(`Há ${plural(unsaved.length, "arquivo", "arquivos")} sem salvar.`, { modal: true, detail: "O que ainda não foi salvo pode entrar em conflito com o que vai chegar." }, "Salvar e continuar");
  return answer !== undefined && vscode.workspace.saveAll(false);
}

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { LinkBranch, LinkCommit, LinkRepo, RepoProblem, RepoSync, SyncOptions, SyncStep } from "../../shared/link.ts";
import type { AnswerStore } from "./AnswerStore.ts";
import { DEPENDENCY_FILES, packagesOf } from "./packages.ts";
import type { Release, ReleaseStore } from "./ReleaseStore.ts";
import { DIVERGED, explain, publicUrl } from "./remote.ts";
import { adder, failure, LOCAL_MS, StepRunner, TRANSFER_MS, type AddStep } from "./StepRunner.ts";

/** Menor que a espera do painel por uma resposta. */
const CHECK_MS = 45_000;
const MAX_COMMITS = 20;
const MAX_BRANCHES = 200;

/** Um app que roda nesta pasta. */
export interface RepoApp {
  key: string;
  cwd: string;
  /** Rodando ou com erro. Um parado de propósito continua parado. */
  active: boolean;
}

interface LocalState {
  head: string;
  branch: string;
  /** Nome local do ramo remoto, como "origin/master". */
  upstream: string;
  remoteName: string;
  remoteBranch: string;
  url: string;
  ahead: number;
  behind: number;
  changed: number;
  incoming: LinkCommit[];
  outgoing: LinkCommit[];
}

type Restart = (keys: string[]) => Promise<string[]>;

/** Uma pasta com Git: a situação dela e a sincronização com o repositório remoto. */
export class Repo extends StepRunner {
  readonly root: string;
  apps: RepoApp[] = [];
  private readonly releases: ReleaseStore;
  private readonly restart: Restart;
  private local: LocalState | undefined;
  private problem: RepoProblem | undefined;
  private checkedAt: number | undefined;
  private release: Release | undefined;
  /** O repositório remoto não tem nada além do que a pessoa tirou ao voltar. */
  private held = false;
  /** De quando era a última busca, depois da nossa. */
  private fetchedAt = 0;

  constructor(root: string, answers: AnswerStore, releases: ReleaseStore, restart: Restart, onChange: () => void) {
    super(answers, onChange);
    this.root = root;
    this.releases = releases;
    this.release = releases.get(root);
    this.restart = restart;
  }

  protected get folder(): string {
    return this.root;
  }

  protected get address(): string {
    return this.local!.url;
  }

  get needsLogin(): boolean {
    return this.problem?.kind === "auth";
  }

  /** Alguém buscou as novidades por fora daqui, como com um git pull: o acesso pode ter sido resolvido. */
  async fetchedOutside(): Promise<boolean> {
    return !this.syncing && (await this.readFetched()).at !== this.fetchedAt;
  }

  /** O Git reescreve este arquivo a cada busca, mesmo sem novidades. */
  private async readFetched(): Promise<{ at: number; worked: boolean }> {
    const { ok, stdout } = await this.git(["rev-parse", "--git-path", "FETCH_HEAD"]);
    const file = ok ? fs.statSync(path.resolve(this.root, stdout.trim()), { throwIfNoEntry: false }) : undefined;
    // Uma busca que falhou deixa o arquivo vazio.
    return { at: file?.mtimeMs ?? 0, worked: Boolean(file?.size) };
  }

  /** Ausente se o ramo não está ligado a um repositório remoto: não há com o que comparar. */
  view(): LinkRepo | undefined {
    const { local, release } = this;
    if (!local && !this.problem) return undefined;
    return {
      root: this.root,
      apps: this.apps.map((app) => app.key),
      branch: local?.branch ?? "",
      url: local?.url ?? "",
      ahead: local?.ahead ?? 0,
      behind: local?.behind ?? 0,
      changed: local?.changed ?? 0,
      incoming: local?.incoming ?? [],
      outgoing: local?.outgoing ?? [],
      checkedAt: this.checkedAt,
      problem: this.problem,
      user: os.userInfo().username,
      savedAnswers: local !== undefined && this.answers.isSaved(local.url),
      unfinished: release?.done === false && !this.syncing,
      release: release && { from: release.from, to: release.to, at: release.at, fromBranch: release.fromBranch, undoneAt: release.undoneAt, done: release.done, held: this.held },
      sync: this.sync,
    };
  }

  /** Lê a pasta e, se pedido, pergunta ao repositório remoto o que há de novo. */
  check(online: boolean): Promise<void> {
    return this.enqueue(async () => {
      await this.readLocal();
      // O git pull de alguém também confere com o remoto, mesmo que a nossa busca falhe em seguida.
      const { at, worked } = await this.readFetched();
      if (worked && at !== this.fetchedAt) this.checkedAt = Math.max(this.checkedAt ?? 0, Math.round(at));
      if (!online || !this.local) return;
      const { ok, output } = await this.gitOnline(["fetch", this.local.remoteName], CHECK_MS);
      this.fetchedAt = (await this.readFetched()).at;
      this.problem = ok ? undefined : explain(output, this.root);
      if (ok) this.checkedAt = Date.now();
      await this.readLocal();
    });
  }

  forgetAnswers(): void {
    if (this.local) this.answers.forget(this.local.url);
  }

  /** Começa a sincronizar ou, sem `options`, só a buscar as novidades. Volta na hora: o andamento aparece no `view`. */
  start(options?: SyncOptions): string | undefined {
    if (this.syncing) return "Este projeto já está sendo sincronizado.";
    if (!this.local) return "Não há um repositório remoto para esta pasta.";
    this.begin({ startedAt: Date.now(), fetchOnly: !options, steps: [] }, (sync) => this.synchronize(sync, options));
    return undefined;
  }

  /** Volta para a versão de antes da última atualização, com as mesmas etapas da ida. */
  undo(stash: boolean): string | undefined {
    if (this.syncing) return "Este projeto já está sendo sincronizado.";
    if (!this.local || !this.release || (this.release.undoneAt !== undefined && this.release.done)) return "Não há uma versão anterior para voltar.";
    this.begin({ startedAt: Date.now(), fetchOnly: false, undo: true, steps: [] }, (sync) => this.goBack(sync, stash));
    return undefined;
  }

  protected async settle({ problem }: RepoSync): Promise<void> {
    if (problem?.kind === "auth") this.problem = problem;
    this.fetchedAt = (await this.readFetched()).at;
    await this.readLocal();
  }

  protected scriptProblem(command: string): string {
    return `"${command}" não deu certo. Os apps continuam com o código que já estava na memória.`;
  }

  /** Os ramos do repositório remoto, do mais novo para o mais antigo. */
  async branches(): Promise<LinkBranch[]> {
    await this.check(true);
    if (!this.local) throw new Error(this.problem?.text ?? "Não há um repositório remoto para esta pasta.");
    return this.enqueue(() => this.readBranches());
  }

  /** Passa a pasta para outro ramo, com as mesmas etapas de uma atualização. */
  switchTo(branch: string, options: SyncOptions): string | undefined {
    if (this.syncing) return "Este projeto já está sendo sincronizado.";
    if (!this.local) return "Não há um repositório remoto para esta pasta.";
    this.begin({ startedAt: Date.now(), fetchOnly: false, steps: [] }, (sync) => this.changeBranch(sync, branch, options));
    return undefined;
  }

  private async readBranches(): Promise<LinkBranch[]> {
    const { remoteName } = this.local!;
    const { stdout } = await this.git(["for-each-ref", "--sort=-committerdate", `--count=${MAX_BRANCHES}`, "--format=%(refname:lstrip=3)%1f%(committerdate:unix)%1f%(contents:subject)", `refs/remotes/${remoteName}`]);
    return stdout.split("\n").filter(Boolean).flatMap((line) => {
      const [name = "", at = "0", title = ""] = line.split("\x1f");
      return name === "HEAD" ? [] : [{ name, at: Number(at) * 1000, title }];
    });
  }

  private async changeBranch(sync: RepoSync, branch: string, options: SyncOptions): Promise<void> {
    const add = adder(sync);
    const { remoteName, head: fromHash, branch: fromBranch } = this.local!;
    const upstream = `${remoteName}/${branch}`;
    const fetch = add("Buscar as novidades", `git fetch ${remoteName}`);
    const stash = options.stash ? add("Guardar as alterações sem commit", "git stash push") : undefined;
    const checkout = add("Trocar de ramo", `git checkout ${branch}`);
    const merge = add("Baixar os commits", `git merge --ff-only ${upstream}`);

    await this.fetchStep(sync, fetch);
    // Só um nome que o repositório tem: o que chega aqui vai para a linha de comando.
    if (!(await this.readBranches()).some((b) => b.name === branch)) throw failure(`O ramo ${branch} não existe mais no repositório.`);
    if (!this.local || branch === this.local.branch) throw failure(`A pasta já está no ramo ${branch}.`);
    const exists = (await this.git(["rev-parse", "--verify", "--quiet", `refs/heads/${branch}`])).ok;
    const [ahead = 0, behind = 0] = exists ? (await this.git(["rev-list", "--left-right", "--count", `refs/heads/${branch}...refs/remotes/${upstream}`])).stdout.trim().split(/\s+/).map(Number) : [];
    if (ahead && behind) throw failure(`No ramo ${branch}, há commits dos dois lados, neste servidor e no repositório. Junte os dois antes, no terminal.`);

    if (stash && this.local.changed) await this.stashStep(stash);
    else if (stash) stash.status = "skipped";
    // Sem ligação com o repositório remoto, o projeto sairia do painel.
    if (exists) await this.git(["branch", `--set-upstream-to=${upstream}`, branch]);
    await this.step(checkout, (onOutput) => this.git(exists ? ["checkout", branch, "--"] : ["checkout", "-b", branch, "--track", `refs/remotes/${upstream}`], TRANSFER_MS, { onOutput }));
    if (behind) await this.step(merge, (onOutput) => this.git(["merge", "--ff-only", upstream], TRANSFER_MS, { onOutput }));
    else merge.status = "skipped";
    const toHash = (await this.git(["rev-parse", "HEAD"])).stdout.trim();
    if (toHash === fromHash) {
      this.keep(undefined); // É o mesmo código, com outro nome.
      return;
    }
    await this.applyRelease(add, options, fromHash, toHash, fromBranch);
  }

  /** Guarda para onde voltar e põe o código novo para rodar. */
  private async applyRelease(add: AddStep, { install, build, restart }: SyncOptions, fromHash: string, toHash: string, fromBranch?: string): Promise<void> {
    const [[from], [to]] = await Promise.all([this.commits(fromHash, 1), this.commits(toHash, 1)]);
    const options = { install, build, restart };
    if (from && to) this.keep({ fromHash, toHash, from, to, fromBranch, at: Date.now(), done: false, options });
    await this.readLocal();
    const at = await this.applyUpdate(add, options, fromHash);
    if (this.release) this.keep({ ...this.release, at: at ?? Date.now(), done: true });
  }

  private async synchronize(sync: RepoSync, options?: SyncOptions): Promise<void> {
    const { upstream, remoteName, remoteBranch, branch } = this.local!;
    const add = adder(sync);
    const fetch = add("Buscar as novidades", `git fetch ${remoteName}`);
    if (!options) return this.fetchStep(sync, fetch);
    const stash = options.stash ? add("Guardar as alterações sem commit", "git stash push") : undefined;
    const merge = add("Baixar os commits", `git merge --ff-only ${upstream}`);
    const push = options.push ? add("Enviar os commits daqui", `git push ${remoteName} ${branch}`) : undefined;

    await this.fetchStep(sync, fetch);
    const { ahead, behind, changed } = this.local!;
    if (ahead && behind) throw failure(DIVERGED);

    if (stash && changed && behind) await this.stashStep(stash);
    else if (stash) stash.status = "skipped";

    if (behind) {
      const before = this.local!.head;
      await this.step(merge, (onOutput) => this.git(["merge", "--ff-only", upstream], TRANSFER_MS, { onOutput }));
      const { install, build, restart } = options;
      // Uma atualização que parou no meio nunca rodou: a versão boa é a de antes dela.
      const unfinished = this.release && !this.release.done && this.release.undoneAt === undefined ? this.release : undefined;
      const [fromHash, toHash] = [unfinished?.fromHash ?? before, (await this.git(["rev-parse", "HEAD"])).stdout.trim()];
      const [[from], [to]] = await Promise.all([this.commits(fromHash, 1), this.commits(toHash, 1)]);
      if (from && to) this.keep({ fromHash, toHash, from, to, fromBranch: unfinished?.fromBranch, at: Date.now(), done: false, options: { install, build, restart } });
      await this.readLocal();
    } else merge.status = "skipped";

    if (push && ahead) await this.step(push, (onOutput) => this.gitOnline(["push", remoteName, `HEAD:refs/heads/${remoteBranch}`], TRANSFER_MS, this.asker(sync), onOutput));
    else if (push) push.status = "skipped";

    const { release } = this;
    if (!release || release.done || release.undoneAt !== undefined) return;
    const { install, build, restart } = options;
    const at = await this.applyUpdate(add, options, release.fromHash);
    this.keep({ ...release, at: at ?? Date.now(), done: true, options: { install, build, restart } });
  }

  private async goBack(sync: RepoSync, wantsStash: boolean): Promise<void> {
    const add = adder(sync);
    const { fromHash, toHash, from, fromBranch, options } = this.release!;
    const stash = wantsStash ? add("Guardar as alterações sem commit", "git stash push") : undefined;
    const reset = add(fromBranch ? "Voltar ao ramo de antes" : "Voltar ao código de antes", fromBranch ? `git checkout ${fromBranch}` : `git reset --keep ${from.id}`);
    await this.readLocal();
    // Alguém pode ter mudado a pasta desde que a página foi aberta, e os commits dele se perderiam.
    if (!this.local || !this.release) throw failure("A pasta mudou depois da atualização, então nada foi trocado. Confira os commits no servidor.");
    if (this.local.head === toHash) {
      if (stash && this.local.changed) await this.stashStep(stash);
      else if (stash) stash.status = "skipped";
      if (fromBranch && (await this.git(["rev-parse", `refs/heads/${fromBranch}`])).stdout.trim() !== fromHash) throw failure(`O ramo ${fromBranch} mudou depois da troca. Escolha-o em Trocar de ramo.`);
      // Os dois recusam em vez de apagar uma alteração sem commit.
      await this.step(reset, (onOutput) => this.git(fromBranch ? ["checkout", fromBranch, "--"] : ["reset", "--keep", fromHash], TRANSFER_MS, { onOutput }));
      this.keep({ ...this.release, undoneAt: Date.now(), done: false });
      await this.readLocal();
    } else for (const step of [stash, reset]) if (step) step.status = "skipped"; // A volta parou depois daqui.
    const at = await this.applyUpdate(add, options, toHash);
    this.keep({ ...this.release!, undoneAt: at ?? Date.now(), done: true });
  }

  private keep(release: Release | undefined): void {
    this.release = release;
    this.releases.set(this.root, release);
  }

  private stashStep(step: SyncStep): Promise<void> {
    // O stash é um commit, que precisa de um autor. O servidor pode não ter um configurado.
    const author = ["-c", "user.name=PMX", "-c", "user.email=pmx@localhost"];
    return this.step(step, (onOutput) => this.git([...author, "stash", "push", "-m", "Guardado pelo PMX antes de sincronizar"], LOCAL_MS, { onOutput }));
  }

  private async fetchStep(sync: RepoSync, step: SyncStep): Promise<void> {
    await this.step(step, (onOutput) => this.gitOnline(["fetch", this.local!.remoteName], TRANSFER_MS, this.asker(sync), onOutput));
    this.problem = undefined;
    this.checkedAt = Date.now();
    await this.readLocal();
  }

  /** O que falta depois de trocar o código, para os apps rodarem o novo. Devolve quando eles começaram a reiniciar. */
  private async applyUpdate(add: AddStep, options: Release["options"], from: string): Promise<number | undefined> {
    let restartedAt: number | undefined;
    const changed = (await this.git(["diff", "--name-only", from, "HEAD"])).stdout.split("\n");
    const dependencies = changed.some((file) => DEPENDENCY_FILES.has(path.posix.basename(file)));
    const steps = this.scriptSteps(add, this.root, packagesOf(this.apps.map((app) => app.cwd), this.root), { install: options.install && dependencies, build: options.build });
    const keys = this.apps.filter((app) => app.active).map((app) => app.key);
    if (options.restart && keys.length) {
      const step = add("Reiniciar os apps", `pmx restart ${keys.join(" ")}`);
      steps.push(() => this.step(step, async () => {
        restartedAt = Date.now();
        const errors = await this.restart(keys);
        return { ok: !errors.length, stdout: "", output: errors.join("\n") };
      }));
    }
    for (const step of steps) await step();
    return restartedAt;
  }

  private async readLocal(): Promise<void> {
    const status = await this.git(["--no-optional-locks", "status", "--porcelain=v2", "--branch", "--untracked-files=no"]);
    if (!status.ok) {
      this.local = undefined;
      this.problem = explain(status.output, this.root);
      return;
    }
    const lines = status.stdout.split("\n");
    const header = (name: string) => lines.find((line) => line.startsWith(`# branch.${name} `))?.slice(`# branch.${name} `.length);
    const branch = header("head") ?? "";
    const upstream = header("upstream");
    const head = header("oid") ?? "";
    // Alguém trocou o código por fora daqui: voltar agora levaria junto o que essa pessoa fez.
    if (this.release && head !== (this.release.undoneAt === undefined ? this.release.toHash : this.release.fromHash)) this.keep(undefined);
    const counts = /^\+(\d+) -(\d+)$/.exec(header("ab") ?? "");
    const config = async (name: string) => (await this.git(["config", `branch.${branch}.${name}`])).stdout.trim();
    const [remoteName, merge] = upstream ? await Promise.all([config("remote"), config("merge")]) : ["", ""];
    if (!upstream || !remoteName || remoteName === ".") {
      this.local = undefined;
      this.problem = undefined;
      return;
    }
    const [address, incoming, outgoing] = await Promise.all([this.git(["remote", "get-url", remoteName]), this.commits(`HEAD..${upstream}`), this.commits(`${upstream}..HEAD`)]);
    this.held = this.release?.undoneAt !== undefined && (await this.git(["rev-parse", upstream])).stdout.trim() === this.release.toHash;
    this.local = {
      head, branch, upstream, remoteName, incoming, outgoing,
      remoteBranch: merge.replace(/^refs\/heads\//, ""),
      url: publicUrl(address.stdout.trim()),
      ahead: Number(counts?.[1] ?? 0),
      behind: Number(counts?.[2] ?? 0),
      changed: lines.filter((line) => /^[12u] /.test(line)).length,
    };
  }

  private async commits(range: string, max = MAX_COMMITS): Promise<LinkCommit[]> {
    const { ok, stdout } = await this.git(["log", `--max-count=${max}`, "--format=%h%x1f%an%x1f%at%x1f%s", range, "--"]);
    if (!ok) return [];
    return stdout.split("\n").filter(Boolean).map((line) => {
      const [id = "", author = "", at = "0", title = ""] = line.split("\x1f");
      return { id, author, at: Number(at) * 1000, title };
    });
  }
}

import { randomUUID } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { LinkCommit, LinkRepo, RepoProblem, RepoSync, SyncOptions, SyncStep } from "../../shared/link.ts";
import type { AnswerStore } from "./AnswerStore.ts";
import { openPrompter, type Ask } from "./prompter.ts";
import type { Release, ReleaseStore } from "./ReleaseStore.ts";
import { DIVERGED, explain, publicUrl } from "./remote.ts";
import { run, type RunResult } from "./run.ts";

const LOCAL_MS = 20_000;
/** Menor que a espera do painel por uma resposta. */
const CHECK_MS = 45_000;
const TRANSFER_MS = 15 * 60_000;
/** Quanto uma pergunta espera a pessoa. */
const QUESTION_MS = 5 * 60_000;
const SCRIPT_MS = 20 * 60_000;
const MAX_COMMITS = 20;

/** Sem perguntas, a não ser pelo `openPrompter`, e em inglês, que é o que o `explain` entende. */
const QUIET_ENV = { GIT_TERMINAL_PROMPT: "0", GCM_INTERACTIVE: "never", GIT_ASKPASS: "", SSH_ASKPASS: "", SSH_ASKPASS_REQUIRE: "never", LC_ALL: "C", LANGUAGE: "C" };
/** Confirmações, como a de um endereço novo no SSH: valem uma vez só. */
const CONFIRM = /\(yes\/no/i;
const DEPENDENCY_FILES = new Set(["package.json", "package-lock.json", "npm-shrinkwrap.json", "pnpm-lock.yaml", "yarn.lock"]);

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

interface Reply {
  value: string;
  remember: boolean;
}

type Restart = (keys: string[]) => Promise<string[]>;

/** Uma pasta com Git: a situação dela e a sincronização com o repositório remoto. */
export class Repo {
  readonly root: string;
  apps: RepoApp[] = [];
  private readonly answers: AnswerStore;
  private readonly releases: ReleaseStore;
  private readonly restart: Restart;
  private readonly onChange: () => void;
  private local: LocalState | undefined;
  private problem: RepoProblem | undefined;
  private checkedAt: number | undefined;
  private sync: RepoSync | undefined;
  private release: Release | undefined;
  /** O repositório remoto não tem nada além do que a pessoa tirou ao voltar. */
  private held = false;
  /** Entrega a resposta da pergunta que está na tela. */
  private reply: ((reply: Reply | undefined) => void) | undefined;
  private gaveUp = false;
  /** O que a pessoa digitou, para nunca aparecer na saída de um comando. */
  private readonly secrets = new Set<string>();
  /** Uma coisa de cada vez: dois comandos do Git na mesma pasta brigariam. */
  private queue: Promise<unknown> = Promise.resolve();

  constructor(root: string, answers: AnswerStore, releases: ReleaseStore, restart: Restart, onChange: () => void) {
    this.root = root;
    this.answers = answers;
    this.releases = releases;
    this.release = releases.get(root);
    this.restart = restart;
    this.onChange = onChange;
  }

  get syncing(): boolean {
    return this.sync !== undefined && this.sync.finishedAt === undefined;
  }

  get needsLogin(): boolean {
    return this.problem?.kind === "auth";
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
      release: release && { from: release.from, to: release.to, at: release.at, undoneAt: release.undoneAt, done: release.done, held: this.held },
      sync: this.sync,
    };
  }

  /** Lê a pasta e, se pedido, pergunta ao repositório remoto o que há de novo. */
  check(online: boolean): Promise<void> {
    return this.enqueue(async () => {
      await this.readLocal();
      if (!online || !this.local) return;
      const { ok, output } = await this.gitOnline(["fetch", this.local.remoteName], CHECK_MS);
      this.problem = ok ? undefined : explain(output, this.root);
      if (ok) this.checkedAt = Date.now();
      await this.readLocal();
    });
  }

  /** Responde à pergunta que está na tela. Sem `reply`, desiste dela. */
  answer(id: string | undefined, reply?: Reply): string | undefined {
    if (!this.reply || (id !== undefined && id !== this.sync?.question?.id)) return "Esta pergunta não está mais esperando resposta.";
    this.reply(reply);
    return undefined;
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

  private begin(sync: RepoSync, work: (sync: RepoSync) => Promise<void>): void {
    this.sync = sync;
    this.gaveUp = false;
    void this.enqueue(async () => {
      try {
        await work(sync);
      } catch (e) {
        sync.problem = e instanceof StepFailure ? e.problem : { kind: "other", text: (e as Error).message };
      }
      if (sync.problem?.kind === "auth") {
        this.problem = sync.problem;
        if (this.gaveUp) sync.problem = { kind: "auth", text: "A pergunta ficou sem resposta, então o comando parou. Nada mudou no servidor." };
      }
      await this.readLocal();
      for (const step of sync.steps) if (step.status === "waiting") step.status = "skipped";
      sync.finishedAt = Date.now();
      this.onChange();
    });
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
    if (ahead && behind) throw new StepFailure({ kind: "other", text: DIVERGED });

    if (stash && changed && behind) await this.stashStep(stash);
    else if (stash) stash.status = "skipped";

    if (behind) {
      const before = this.local!.head;
      await this.step(merge, (onOutput) => this.git(["merge", "--ff-only", upstream], TRANSFER_MS, { onOutput }));
      const { install, build, restart } = options;
      // Uma atualização que parou no meio nunca rodou: a versão boa é a de antes dela.
      const unfinished = this.release && !this.release.done && this.release.undoneAt === undefined ? this.release.fromHash : undefined;
      const [fromHash, toHash] = [unfinished ?? before, (await this.git(["rev-parse", "HEAD"])).stdout.trim()];
      const [[from], [to]] = await Promise.all([this.commits(fromHash, 1), this.commits(toHash, 1)]);
      if (from && to) this.keep({ fromHash, toHash, from, to, at: Date.now(), done: false, options: { install, build, restart } });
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
    const { fromHash, toHash, from, options } = this.release!;
    const stash = wantsStash ? add("Guardar as alterações sem commit", "git stash push") : undefined;
    const reset = add("Voltar ao código de antes", `git reset --keep ${from.id}`);
    await this.readLocal();
    // Alguém pode ter mudado a pasta desde que a página foi aberta, e os commits dele se perderiam.
    if (!this.local || !this.release) throw new StepFailure({ kind: "other", text: "A pasta mudou depois da atualização, então nada foi trocado. Confira os commits no servidor." });
    if (this.local.head === toHash) {
      if (stash && this.local.changed) await this.stashStep(stash);
      else if (stash) stash.status = "skipped";
      // O --keep recusa em vez de apagar uma alteração sem commit.
      await this.step(reset, (onOutput) => this.git(["reset", "--keep", fromHash], TRANSFER_MS, { onOutput }));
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

  /** Mostra cada pergunta à pessoa e espera. Depois que ela desiste, as seguintes nem aparecem. */
  private asker(sync: RepoSync): (question: string) => Promise<Reply | undefined> {
    return (text) => new Promise((resolve) => {
      if (this.gaveUp) return resolve(undefined);
      const timer = setTimeout(() => this.reply?.(undefined), QUESTION_MS);
      this.reply = (reply) => {
        clearTimeout(timer);
        this.reply = undefined;
        sync.question = undefined;
        this.gaveUp = !reply;
        this.onChange();
        resolve(reply);
      };
      // Na dúvida, esconde: só o usuário e uma confirmação podem aparecer.
      sync.question = { id: randomUUID(), text: text.trim(), secret: !/^username/i.test(text) && !CONFIRM.test(text) };
      this.onChange();
    });
  }

  /** O que falta depois de trocar o código, para os apps rodarem o novo. Devolve quando eles começaram a reiniciar. */
  private async applyUpdate(add: ReturnType<typeof adder>, options: Release["options"], from: string): Promise<number | undefined> {
    let restartedAt: number | undefined;
    const changed = (await this.git(["diff", "--name-only", from, "HEAD"])).stdout.split("\n");
    const dependencies = changed.some((file) => DEPENDENCY_FILES.has(path.posix.basename(file)));
    const packages = this.packages();
    const place = (folder: string) => (packages.length > 1 ? ` em ${path.relative(this.root, folder) || "."}` : "");
    const steps: Array<() => Promise<void>> = [];
    for (const folder of options.install && dependencies ? packages : []) {
      const command = `${managerOf(folder, this.root)} install`;
      const step = add(`Instalar as dependências${place(folder)}`, command);
      // Com NODE_ENV=production, o que o build usa ficaria de fora.
      steps.push(() => this.step(step, (onOutput) => run(command, undefined, { cwd: folder, timeoutMs: SCRIPT_MS, env: { NODE_ENV: undefined }, onOutput })));
    }
    for (const folder of options.build ? packages.filter((f) => scriptsOf(f).build !== undefined) : []) {
      const command = `${managerOf(folder, this.root)} run build`;
      const step = add(`Compilar${place(folder)}`, command);
      steps.push(() => this.step(step, (onOutput) => run(command, undefined, { cwd: folder, timeoutMs: SCRIPT_MS, onOutput })));
    }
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

  private async step(step: SyncStep, work: (onOutput: (output: string) => void) => Promise<RunResult>): Promise<void> {
    step.status = "running";
    this.onChange();
    const { ok, output } = await work((text) => {
      step.output = this.hideSecrets(text);
      this.onChange();
    });
    step.output = this.hideSecrets(output);
    step.status = ok ? "done" : "failed";
    this.onChange();
    if (ok) return;
    const script = !step.command.startsWith("git ");
    throw new StepFailure(script ? { kind: "other", text: `"${step.command}" não deu certo. Os apps continuam com o código que já estava na memória.` } : explain(output, this.root));
  }

  private hideSecrets(text: string): string {
    return [...this.secrets].reduce((clean, secret) => clean.replaceAll(secret, "•••"), text);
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

  /**
   * Um comando que fala com o repositório remoto. Vale o que o Git desta máquina já sabe usar, como
   * as chaves SSH. Se ele perguntar algo, serve uma resposta guardada ou, com `ask`, a da pessoa.
   */
  private async gitOnline(args: string[], timeoutMs: number, ask?: (question: string) => Promise<Reply | undefined>, onOutput?: (output: string) => void): Promise<RunResult> {
    if (!ask && this.answers.isEmpty) return this.git(args, timeoutMs, { onOutput });
    const { url } = this.local!;
    const known = new Set<string>();
    const given = new Map<string, Reply>();
    const answer: Ask = async (question) => {
      // Perguntar de novo quer dizer que a resposta não serviu.
      const saved = known.has(question) || given.has(question) ? undefined : this.answers.find(url, question);
      if (saved !== undefined) known.add(question);
      const reply = saved === undefined ? await ask?.(question) : undefined;
      if (reply) given.set(question, reply);
      const value = saved ?? reply?.value;
      if (value && !/^username/i.test(question) && !CONFIRM.test(question)) this.secrets.add(value);
      return value;
    };
    const prompter = await openPrompter(answer);
    const result = await this.git(args, timeoutMs, { onOutput, env: prompter.env }).finally(prompter.close);
    if (result.ok) {
      const lasting = [...given].filter(([question]) => !CONFIRM.test(question));
      if (lasting.length) this.answers.set(url, Object.fromEntries(lasting.map(([question, { value }]) => [question, value])), lasting.some(([, { remember }]) => remember));
      return result;
    }
    if (!known.size || explain(result.output, this.root).kind !== "auth") return result;
    this.answers.forget(url, [...known]);
    // O que estava guardado não vale mais: começa de novo, agora perguntando.
    return ask && !given.size ? this.gitOnline(args, timeoutMs, ask, onOutput) : result;
  }

  private git(args: string[], timeoutMs = LOCAL_MS, more: { onOutput?: (output: string) => void; env?: Record<string, string> } = {}): Promise<RunResult> {
    return run("git", args, { cwd: this.root, timeoutMs, onOutput: more.onOutput, env: { ...QUIET_ENV, ...more.env } });
  }

  /** As pastas com o package.json de cada app: a dele, ou a mais próxima acima. */
  private packages(): string[] {
    const found = this.apps.flatMap(({ cwd }) => {
      for (let folder = path.resolve(cwd); isInside(folder, this.root); folder = path.dirname(folder)) {
        if (fs.existsSync(path.join(folder, "package.json"))) return [folder];
      }
      return [];
    });
    return [...new Set(found)];
  }

  private enqueue<T>(work: () => Promise<T>): Promise<T> {
    const result = this.queue.then(work);
    this.queue = result.catch(() => {});
    return result;
  }
}

class StepFailure extends Error {
  readonly problem: RepoProblem;
  constructor(problem: RepoProblem) {
    super(problem.text);
    this.problem = problem;
  }
}

const adder = (sync: RepoSync) => (title: string, command: string): SyncStep => {
  const step: SyncStep = { title, command, status: "waiting", output: "" };
  sync.steps.push(step);
  return step;
};

function isInside(folder: string, root: string): boolean {
  const relative = path.relative(root, folder);
  return relative === "" || (relative !== ".." && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative));
}

function scriptsOf(folder: string): Record<string, unknown> {
  try {
    return JSON.parse(fs.readFileSync(path.join(folder, "package.json"), "utf8")).scripts ?? {};
  } catch {
    return {};
  }
}

/** Pelo arquivo que cada um deixa, na pasta do app ou acima dela. */
function managerOf(folder: string, root: string): "npm" | "pnpm" | "yarn" {
  for (let current = folder; isInside(current, root); current = path.dirname(current)) {
    const has = (name: string) => fs.existsSync(path.join(current, name));
    if (has("package-lock.json")) return "npm";
    if (has("pnpm-lock.yaml")) return "pnpm";
    if (has("yarn.lock")) return "yarn";
  }
  return "npm";
}

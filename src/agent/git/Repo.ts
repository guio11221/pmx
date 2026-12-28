import fs from "node:fs";
import path from "node:path";
import type { LinkCommit, LinkRepo, RepoProblem, RepoSync, SyncOptions, SyncStep } from "../../shared/link.ts";
import type { Login, LoginStore } from "./LoginStore.ts";
import { DIVERGED, explain, parseRemote, type Remote } from "./remote.ts";
import { run, type RunResult } from "./run.ts";

const LOCAL_MS = 20_000;
/** Menor que a espera do painel por uma resposta. */
const CHECK_MS = 45_000;
const TRANSFER_MS = 5 * 60_000;
const SCRIPT_MS = 20 * 60_000;
const MAX_COMMITS = 20;

/** Sem perguntas, e em inglês, que é o que o `explain` entende. */
const QUIET_ENV = { GIT_TERMINAL_PROMPT: "0", GCM_INTERACTIVE: "never", GIT_ASKPASS: "", SSH_ASKPASS: "", LC_ALL: "C", LANGUAGE: "C" };
/** Responde ao Git com o que está no ambiente dele. Assim o token não aparece na lista de processos. */
const HELPER = '!f() { test "$1" = get && echo "username=$PMX_GIT_USER" && echo "password=$PMX_GIT_TOKEN"; }; f';
const DEPENDENCY_FILES = new Set(["package.json", "package-lock.json", "npm-shrinkwrap.json", "pnpm-lock.yaml", "yarn.lock"]);

/** Um app que roda nesta pasta. */
export interface RepoApp {
  key: string;
  cwd: string;
  /** Rodando ou com erro. Um parado de propósito continua parado. */
  active: boolean;
}

interface LocalState {
  branch: string;
  /** Nome local do ramo remoto, como "origin/master". */
  upstream: string;
  remoteName: string;
  remoteBranch: string;
  remote: Remote;
  ahead: number;
  behind: number;
  changed: number;
  incoming: LinkCommit[];
  outgoing: LinkCommit[];
}

type Restart = (keys: string[]) => Promise<string[]>;

/** Uma pasta com Git: a situação dela e a sincronização com o repositório remoto. */
export class Repo {
  readonly root: string;
  apps: RepoApp[] = [];
  private readonly logins: LoginStore;
  private readonly restart: Restart;
  private readonly onChange: () => void;
  private local: LocalState | undefined;
  private problem: RepoProblem | undefined;
  private checkedAt: number | undefined;
  private sync: RepoSync | undefined;
  /** O commit de antes, enquanto as etapas depois de baixar não terminarem. */
  private updatedFrom: string | undefined;
  /** Uma coisa de cada vez: dois comandos do Git na mesma pasta brigariam. */
  private queue: Promise<unknown> = Promise.resolve();

  constructor(root: string, logins: LoginStore, restart: Restart, onChange: () => void) {
    this.root = root;
    this.logins = logins;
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
    const { local } = this;
    if (!local && !this.problem) return undefined;
    return {
      root: this.root,
      apps: this.apps.map((app) => app.key),
      branch: local?.branch ?? "",
      url: local?.remote.url ?? "",
      ahead: local?.ahead ?? 0,
      behind: local?.behind ?? 0,
      changed: local?.changed ?? 0,
      incoming: local?.incoming ?? [],
      outgoing: local?.outgoing ?? [],
      checkedAt: this.checkedAt,
      problem: this.problem,
      canLogin: local?.remote.origin !== undefined,
      savedLogin: local !== undefined && this.logins.isSaved(local.remote),
      canBuild: this.packages().some((folder) => scriptsOf(folder).build !== undefined),
      unfinished: this.updatedFrom !== undefined && !this.syncing,
      sync: this.sync,
    };
  }

  /** Lê a pasta e, se pedido, pergunta ao repositório remoto o que há de novo. */
  check(online: boolean): Promise<void> {
    return this.enqueue(async () => {
      await this.readLocal();
      if (!online || !this.local) return;
      const { ok, output } = await this.fetch(CHECK_MS);
      this.problem = ok ? undefined : explain(output, this.root);
      if (ok) this.checkedAt = Date.now();
      await this.readLocal();
    });
  }

  /** Só guarda o que funcionou. Devolve o que deu errado. */
  login(login: Login, save: boolean): Promise<string | undefined> {
    return this.enqueue(async () => {
      const { local } = this;
      if (!local?.remote.origin) return "Este repositório não aceita entrar com um token.";
      const { ok, output } = await this.fetch(CHECK_MS, login);
      if (!ok) return explain(output, this.root).kind === "auth" ? "O repositório recusou este token. Confira se ele não venceu e se vale para este repositório." : explain(output, this.root).text;
      this.logins.set(local.remote, login, save);
      this.problem = undefined;
      this.checkedAt = Date.now();
      await this.readLocal();
      return undefined;
    });
  }

  forgetLogin(): void {
    if (this.local) this.logins.forget(this.local.remote);
  }

  /** Começa a sincronizar e volta na hora. O andamento aparece no `view`. */
  start(options: SyncOptions): string | undefined {
    if (this.syncing) return "Este projeto já está sendo sincronizado.";
    if (!this.local) return "Não há um repositório remoto para esta pasta.";
    const sync: RepoSync = { startedAt: Date.now(), steps: [] };
    this.sync = sync;
    void this.enqueue(async () => {
      try {
        await this.synchronize(sync, options);
      } catch (e) {
        sync.problem = e instanceof StepFailure ? e.problem : { kind: "other", text: (e as Error).message };
      }
      if (sync.problem?.kind === "auth") this.problem = sync.problem;
      await this.readLocal();
      for (const step of sync.steps) if (step.status === "waiting") step.status = "skipped";
      sync.finishedAt = Date.now();
      this.onChange();
    });
    return undefined;
  }

  private async synchronize(sync: RepoSync, options: SyncOptions): Promise<void> {
    const { upstream, remoteName, remoteBranch, branch } = this.local!;
    const add = (title: string, command: string): SyncStep => {
      const step: SyncStep = { title, command, status: "waiting", output: "" };
      sync.steps.push(step);
      return step;
    };
    const fetch = add("Buscar as novidades", `git fetch ${remoteName}`);
    const stash = options.stash ? add("Guardar as alterações sem commit", "git stash push") : undefined;
    const merge = add("Baixar os commits", `git merge --ff-only ${upstream}`);
    const push = options.push ? add("Enviar os commits daqui", `git push ${remoteName} ${branch}`) : undefined;

    await this.step(fetch, (onOutput) => this.fetch(TRANSFER_MS, undefined, onOutput));
    this.problem = undefined;
    this.checkedAt = Date.now();
    await this.readLocal();
    const { ahead, behind, changed } = this.local!;
    if (ahead && behind) throw new StepFailure({ kind: "other", text: DIVERGED });

    if (stash && changed && behind) {
      // O stash é um commit, que precisa de um autor. O servidor pode não ter um configurado.
      const author = ["-c", "user.name=PMX", "-c", "user.email=pmx@localhost"];
      await this.step(stash, (onOutput) => this.git([...author, "stash", "push", "-m", "Guardado pelo PMX antes de sincronizar"], LOCAL_MS, { onOutput }));
    } else if (stash) stash.status = "skipped";

    if (behind) {
      const before = (await this.git(["rev-parse", "HEAD"])).stdout.trim();
      await this.step(merge, (onOutput) => this.git(["merge", "--ff-only", upstream], TRANSFER_MS, { onOutput }));
      this.updatedFrom ??= before;
      await this.readLocal();
    } else merge.status = "skipped";

    if (push && ahead) await this.step(push, (onOutput) => this.gitOnline(["push", remoteName, `HEAD:refs/heads/${remoteBranch}`], TRANSFER_MS, undefined, onOutput));
    else if (push) push.status = "skipped";

    if (this.updatedFrom !== undefined) await this.applyUpdate(add, options, this.updatedFrom);
    this.updatedFrom = undefined;
  }

  /** O que falta depois de baixar, para os apps rodarem o código novo. */
  private async applyUpdate(add: (title: string, command: string) => SyncStep, options: SyncOptions, from: string): Promise<void> {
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
        const errors = await this.restart(keys);
        return { ok: !errors.length, stdout: "", output: errors.join("\n") };
      }));
    }
    for (const step of steps) await step();
  }

  private async step(step: SyncStep, work: (onOutput: (output: string) => void) => Promise<RunResult>): Promise<void> {
    step.status = "running";
    this.onChange();
    const { ok, output } = await work((text) => {
      step.output = this.hideToken(text);
      this.onChange();
    });
    step.output = this.hideToken(output);
    step.status = ok ? "done" : "failed";
    this.onChange();
    if (ok) return;
    const script = !step.command.startsWith("git ");
    throw new StepFailure(script ? { kind: "other", text: `"${step.command}" não deu certo. Os apps continuam com o código que já estava na memória.` } : explain(output, this.root));
  }

  private hideToken(text: string): string {
    const token = this.local && this.logins.find(this.local.remote)?.token;
    return token ? text.replaceAll(token, "•••") : text;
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
    const counts = /^\+(\d+) -(\d+)$/.exec(header("ab") ?? "");
    const config = async (name: string) => (await this.git(["config", `branch.${branch}.${name}`])).stdout.trim();
    const [remoteName, merge] = upstream ? await Promise.all([config("remote"), config("merge")]) : ["", ""];
    if (!upstream || !remoteName || remoteName === ".") {
      this.local = undefined;
      this.problem = undefined;
      return;
    }
    const [address, incoming, outgoing] = await Promise.all([this.git(["remote", "get-url", remoteName]), this.commits(`HEAD..${upstream}`), this.commits(`${upstream}..HEAD`)]);
    this.local = {
      branch, upstream, remoteName, incoming, outgoing,
      remoteBranch: merge.replace(/^refs\/heads\//, ""),
      remote: parseRemote(address.stdout.trim()),
      ahead: Number(counts?.[1] ?? 0),
      behind: Number(counts?.[2] ?? 0),
      changed: lines.filter((line) => /^[12u] /.test(line)).length,
    };
  }

  private async commits(range: string): Promise<LinkCommit[]> {
    const { ok, stdout } = await this.git(["log", `--max-count=${MAX_COMMITS}`, "--format=%h%x1f%an%x1f%at%x1f%s", range, "--"]);
    if (!ok) return [];
    return stdout.split("\n").filter(Boolean).map((line) => {
      const [id = "", author = "", at = "0", title = ""] = line.split("\x1f");
      return { id, author, at: Number(at) * 1000, title };
    });
  }

  private fetch(timeoutMs: number, login?: Login, onOutput?: (output: string) => void): Promise<RunResult> {
    return this.gitOnline(["fetch", this.local!.remoteName], timeoutMs, login, onOutput);
  }

  /** Um comando que fala com o repositório remoto, com o token se houver um. Senão, vale o que o Git já sabe usar. */
  private gitOnline(args: string[], timeoutMs: number, login?: Login, onOutput?: (output: string) => void): Promise<RunResult> {
    const { remote } = this.local!;
    const used = login ?? this.logins.find(remote);
    if (!used || !remote.origin) return this.git(args, timeoutMs, { onOutput });
    // Só para este site: um endereço dentro do repositório não pode receber o token.
    const config = ["-c", "credential.helper=", "-c", `credential.${remote.origin}.helper=`, "-c", `credential.${remote.origin}.helper=${HELPER}`];
    if (remote.sshPrefix) config.push("-c", `url.${remote.origin}/.insteadOf=${remote.sshPrefix}`);
    return this.git([...config, ...args], timeoutMs, { onOutput, env: { PMX_GIT_USER: used.user, PMX_GIT_TOKEN: used.token } });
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

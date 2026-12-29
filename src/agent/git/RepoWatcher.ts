import path from "node:path";
import type { LinkApp, LinkBranch, LinkRepo, RepoRequest } from "../../shared/link.ts";
import { AnswerStore } from "./AnswerStore.ts";
import { ReleaseStore } from "./ReleaseStore.ts";
import { Repo } from "./Repo.ts";
import { run } from "./run.ts";

/** A pasta pode mudar a qualquer hora, por alguém no terminal. */
const LOCAL_MS = 30_000;
const REMOTE_MS = 5 * 60_000;
/** Sem acesso, insistir não resolve: só a pessoa pode entrar. Se ela usar o Git nesta pasta, ou conectar outro projeto, tenta na hora. */
const NO_ACCESS_MS = 60 * 60_000;
const FIND_MS = 20_000;

/**
 * Acha os repositórios onde os apps rodam e compara cada um com o remoto. Como nos discos, a
 * leitura corre por fora, e o resultado aparece no envio seguinte.
 */
export class RepoWatcher {
  private readonly repos = new Map<string, Repo>();
  readonly answers = new AnswerStore();
  private readonly releases = new ReleaseStore();
  private readonly restart: (keys: string[]) => Promise<string[]>;
  private readonly onProgress: () => void;
  private readonly askedAt = new Map<Repo, number>();
  /** As respostas que havia na última tentativa de cada um. */
  private readonly triedWith = new Map<Repo, number>();
  private readAt = -Infinity;
  private folders = "";
  private reading = false;

  constructor(restart: (keys: string[]) => Promise<string[]>, onProgress: () => void) {
    this.restart = restart;
    this.onProgress = onProgress;
  }

  read(apps: LinkApp[]): LinkRepo[] {
    const folders = [...new Set(apps.flatMap((app) => app.cwd ?? []))].sort().join("\n");
    if (!this.reading && (folders !== this.folders || performance.now() - this.readAt > LOCAL_MS)) {
      this.reading = true;
      this.folders = folders;
      void this.refresh(apps).catch(console.error).finally(() => {
        this.readAt = performance.now();
        this.reading = false;
      });
    }
    return [...this.repos.values()].flatMap((repo) => repo.view() ?? []);
  }

  /** Os ramos que dá para usar em uma pasta. */
  async branches(root: string): Promise<LinkBranch[]> {
    const repo = this.repos.get(root);
    if (!repo) throw new Error("Este projeto não está mais ligado a um repositório.");
    return repo.branches();
  }

  /** Devolve os erros, como as outras ações. */
  async handle(root: string, request: Exclude<RepoRequest, { type: "branches" }>): Promise<string[]> {
    const repo = this.repos.get(root);
    if (!repo) return ["Este projeto não está mais ligado a um repositório."];
    switch (request.type) {
      case "check": {
        await repo.check(true);
        const problem = repo.view()?.problem;
        return problem && problem.kind !== "auth" ? [problem.text] : [];
      }
      case "forget":
        repo.forgetAnswers();
        return [];
      case "connect": return errorsOf(repo.start());
      case "sync": return errorsOf(repo.start(request.options));
      case "switch": return errorsOf(repo.switchTo(request.branch, request.options));
      case "undo": return errorsOf(repo.undo(request.stash));
      case "answer": return errorsOf(repo.answer(request.id, { value: request.value, remember: request.remember }));
      case "cancel": return errorsOf(repo.answer(undefined));
    }
  }

  private async refresh(apps: LinkApp[]): Promise<void> {
    const placed = await Promise.all(apps.map(async (app) => ({ app, root: app.cwd && (await rootOf(app.cwd)) })));
    const found = Map.groupBy(placed.filter((p) => p.root), (p) => p.root!);
    for (const [root, repo] of this.repos) if (!found.has(root) && !repo.syncing) this.repos.delete(root);
    await Promise.all([...found].map(async ([root, own]) => {
      const repo = this.repos.get(root) ?? new Repo(root, this.answers, this.releases, this.restart, this.onProgress);
      this.repos.set(root, repo);
      repo.apps = own.map(({ app }) => ({ key: app.key, cwd: app.cwd!, active: app.status !== "stopped" && app.status !== "finished" }));
      if (repo.syncing) return;
      const wait = repo.needsLogin ? NO_ACCESS_MS : REMOTE_MS;
      const due = performance.now() - (this.askedAt.get(repo) ?? -Infinity) > wait || (repo.needsLogin && (this.triedWith.get(repo) !== this.answers.version || (await repo.fetchedOutside())));
      if (due) {
        this.askedAt.set(repo, performance.now());
        this.triedWith.set(repo, this.answers.version);
      }
      await repo.check(due);
    }));
  }
}

const errorsOf = (problem: string | undefined): string[] => (problem ? [problem] : []);

/** A raiz do repositório de uma pasta. Ausente se ela não está em um, ou está mas não faz parte dele. */
async function rootOf(folder: string): Promise<string | undefined> {
  const git = (...args: string[]) => run("git", args, { cwd: folder, timeoutMs: FIND_MS, env: { LC_ALL: "C" } });
  const found = await git("rev-parse", "--show-toplevel");
  if (!found.ok) {
    // De outro usuário: a pessoa precisa saber, em vez de o projeto só não aparecer.
    const owned = /dubious ownership in repository at '(.+)'/.exec(found.output)?.[1];
    return owned && path.resolve(owned);
  }
  // Uma pasta pessoal com Git não é o repositório de tudo o que está dentro dela.
  const files = await git("ls-tree", "--name-only", "HEAD");
  return files.stdout.trim() ? path.resolve(found.stdout.trim()) : undefined;
}

import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { MAX_EDIT_BYTES, type GitFile, type GitOriginal, type GitRequest, type GitStatus } from "../../shared/link.ts";
import { explain } from "../git/remote.ts";
import { run } from "../git/run.ts";
import type { BackupStore } from "./BackupStore.ts";
import { realOf } from "./protect.ts";

const READ_MS = 20_000;
/** Um gancho do projeto pode rodar os testes, mas a página só espera um minuto. */
const COMMIT_MS = 50_000;
const MAX_FILES = 2000;
const MAX_OUTPUT = 16 * 1024 * 1024;
/** Em inglês, que é o que o `explain` entende. Sem travar o repositório só para olhar. */
const ENV = { LC_ALL: "C", LANGUAGE: "C", GIT_TERMINAL_PROMPT: "0", GIT_OPTIONAL_LOCKS: "0" };

/** O que mudou em um projeto desde o último commit, para quem edita pelo painel. */
export class GitFiles {
  private readonly backups: BackupStore;

  constructor(backups: BackupStore) {
    this.backups = backups;
  }

  async run(request: GitRequest): Promise<unknown> {
    switch (request.type) {
      case "git-status": return this.status(request.path);
      case "git-original": return this.original(request.path);
      case "git-discard": return this.discard(request.path, request.files);
      case "git-commit": return this.commit(request.path, request.files, request.message);
    }
  }

  private async status(folder: string): Promise<GitStatus> {
    const top = await git(folder, ["rev-parse", "--show-cdup"]);
    if (!top.ok && /not a git repository/i.test(top.error)) return { files: [], ahead: 0, behind: 0 };
    // A partir da pasta pedida, e não o caminho do Git, que troca os atalhos pelo lugar de verdade.
    const root = path.resolve(folder, read(top, folder).trimEnd());
    const listed = read(await git(root, ["status", "--porcelain=v2", "--branch", "--untracked-files=all", "--no-renames", "-z"]), root);
    const status = parseStatus(listed);
    return { ...status, root, files: status.files.slice(0, MAX_FILES), cut: status.files.length > MAX_FILES || undefined };
  }

  /** O arquivo no último commit. Sem `content`, ele não estava lá, ou não é um texto que dê para comparar. */
  private async original(file: string): Promise<GitOriginal> {
    const folder = path.dirname(file);
    const { ok, stdout } = await git(folder, ["cat-file", "blob", `HEAD:./${path.basename(file)}`]);
    if (!ok || stdout.length > MAX_EDIT_BYTES || stdout.includes(0)) return {};
    try {
      return { content: new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(stdout) };
    } catch {
      return {};
    }
  }

  /** Volta ao último commit. O que havia fica nas versões anteriores, porque o Git não guarda o que nunca teve commit. */
  private async discard(folder: string, names: string[]): Promise<void> {
    const { root, files } = await this.chosen(folder, names);
    for (const { path: name } of files) {
      const file = path.join(root, name);
      const stat = fs.lstatSync(file, { throwIfNoEntry: false });
      if (stat?.isFile() && stat.size <= MAX_EDIT_BYTES) this.backups.add(realOf(file), fs.readFileSync(file));
    }
    const added = files.filter((f) => f.state === "new").map((f) => f.path);
    const tracked = files.filter((f) => f.state !== "new").map((f) => f.path);
    if (added.length) {
      read(await git(root, ["rm", "--cached", "--force", "--quiet", "--ignore-unmatch", "--", ...added]), root);
      for (const name of added) fs.rmSync(path.join(root, name), { force: true });
    }
    if (tracked.length) read(await git(root, ["restore", "--source=HEAD", "--staged", "--worktree", "--", ...tracked]), root);
  }

  /** Só os escolhidos entram. O que alguém já tinha separado com "git add" continua separado. */
  private async commit(folder: string, names: string[], message: string): Promise<void> {
    const { root, files } = await this.chosen(folder, names);
    const added = files.filter((f) => f.untracked).map((f) => f.path);
    // Só avisa que eles existem: se um gancho recusar o commit, nada fica separado pela metade.
    if (added.length) read(await git(root, ["add", "--intent-to-add", "--", ...added]), root);
    const { ok, output } = await run("git", ["--literal-pathspecs", "commit", "--only", "--quiet", "-m", message, "--", ...files.map((f) => f.path)], { cwd: root, timeoutMs: COMMIT_MS, env: ENV });
    if (ok) return;
    if (added.length) await git(root, ["rm", "--cached", "--quiet", "--ignore-unmatch", "--", ...added]);
    if (/tell me who you are|auto-detect email|empty ident/i.test(output)) {
      throw new Error('O Git deste servidor não sabe quem você é. Rode uma vez no terminal dele:\ngit config --global user.name "Seu nome"\ngit config --global user.email "voce@exemplo.com"');
    }
    const problem = explain(output, root).text;
    // Um gancho do projeto diz o motivo com as palavras dele.
    throw new Error(/^(fatal|error):/m.test(output) ? problem : `O commit não foi feito. O que apareceu:\n${output.slice(-1500)}`);
  }

  /** Confere os nomes com o que mudou de verdade: a lista da tela pode ser velha. */
  private async chosen(folder: string, names: string[]): Promise<{ root: string; files: GitFile[] }> {
    const { root, files } = await this.status(folder);
    if (!root) throw new Error("Esta pasta não tem um repositório do Git.");
    const wanted = new Set(names);
    const found = files.filter((f) => wanted.has(f.path));
    if (found.length !== wanted.size) throw new Error("A lista de mudanças ficou velha. Atualize e escolha de novo.");
    if (found.some((f) => f.state === "conflict")) throw new Error("Há arquivos em conflito. Resolva pelo terminal, onde o Git diz o que falta.");
    return { root, files: found };
  }
}

/** Lê a saída de "git status --porcelain=v2 --branch -z". */
export function parseStatus(text: string): GitStatus {
  const status: GitStatus = { files: [], ahead: 0, behind: 0 };
  for (const line of text.split("\0")) {
    const [kind, state = ""] = line.split(" ", 2);
    const after = (fields: number) => line.split(" ").slice(fields).join(" ");
    if (kind === "#") {
      if (state === "branch.head") status.branch = after(2);
      else if (state === "branch.upstream") status.upstream = after(2);
      else if (state === "branch.ab") [status.ahead, status.behind] = after(2).split(" ").map((n) => Math.abs(Number(n))) as [number, number];
    } else if (kind === "?") status.files.push({ path: after(1), state: "new", untracked: true });
    else if (kind === "u") status.files.push({ path: after(10), state: "conflict" });
    else if (kind === "1") status.files.push({ path: after(8), state: state[0] === "A" || state[1] === "A" ? "new" : state.includes("D") ? "deleted" : "changed" });
  }
  status.files.sort((a, b) => a.path.localeCompare(b.path));
  return status;
}

interface Answer {
  ok: boolean;
  stdout: Buffer;
  error: string;
}

function git(cwd: string, args: string[]): Promise<Answer> {
  return new Promise((resolve) => {
    // Os nomes valem como estão: um "*" neles não escolhe outros arquivos.
    execFile("git", ["--literal-pathspecs", ...args], { cwd, env: { ...process.env, ...ENV }, encoding: "buffer", maxBuffer: MAX_OUTPUT, timeout: READ_MS, windowsHide: true },
      (e, stdout, stderr) => resolve({ ok: !e, stdout, error: stderr.toString() || (e?.message ?? "") }));
  });
}

function read({ ok, stdout, error }: Answer, root: string): string {
  if (!ok) throw new Error(explain(error, root).text);
  return stdout.toString();
}

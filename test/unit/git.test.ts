import assert from "node:assert/strict";
import { execFile, spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { after, before, beforeEach, describe, test } from "node:test";
import { promisify } from "node:util";
import type { LinkApp, LinkRepo, SyncOptions } from "../../src/shared/link.ts";
import { until } from "../e2e/Sandbox.ts";

const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), "pmx-git-")));
process.env.PMX_HOME = path.join(root, "home");
// A configuração de quem roda os testes não pode mudar o resultado, nem guardar o token deles.
process.env.GIT_CONFIG_GLOBAL = path.join(root, "gitconfig");
process.env.GIT_CONFIG_NOSYSTEM = "1";
fs.writeFileSync(process.env.GIT_CONFIG_GLOBAL, "[user]\n\tname = Ana\n\temail = ana@teste.dev\n[init]\n\tdefaultBranch = master\n[core]\n\tautocrlf = false\n");

const { RepoWatcher } = await import("../../src/agent/git/RepoWatcher.ts");
const { explain, parseRemote } = await import("../../src/agent/git/remote.ts");

const TOKEN = "ghp_segredo123";
const ALL: SyncOptions = { stash: false, push: false, install: true, build: true, restart: true };
const execute = promisify(execFile);
/** Sem bloquear, porque o servidor do Git roda neste mesmo processo. */
const git = async (cwd: string, ...args: string[]) => (await execute("git", args, { cwd, timeout: 20_000 })).stdout.trim();
const write = (folder: string, name: string, content: string) => fs.writeFileSync(path.join(folder, name), content);

test("git: entende endereços https e ssh, sem mostrar a senha", () => {
  assert.deepEqual(parseRemote("https://ana:senha@github.com/ana/loja.git"), { url: "https://github.com/ana/loja", origin: "https://github.com" });
  assert.deepEqual(parseRemote("git@github.com:ana/loja.git"), { url: "https://github.com/ana/loja", origin: "https://github.com", sshPrefix: "git@github.com:" });
  assert.deepEqual(parseRemote("ssh://git@git.exemplo.com:2222/ana/loja.git"), { url: "https://git.exemplo.com/ana/loja", origin: "https://git.exemplo.com", sshPrefix: "ssh://git@git.exemplo.com:2222/" });
  assert.equal(parseRemote("git@github-empresa:ana/loja.git").origin, undefined, "um apelido do ssh não existe em https");
  assert.equal(parseRemote("http://git.exemplo.com/loja.git").origin, undefined, "o token passaria aberto");
  assert.equal(parseRemote("C:\\repos\\loja.git").url, "C:\\repos\\loja.git");
});

test("git: diz o que houve em português", () => {
  assert.equal(explain("fatal: could not read Username for 'https://github.com': terminal prompts disabled", "x").kind, "auth");
  assert.equal(explain("remote: Repository not found.\nfatal: repository 'https://github.com/a/b/' not found", "x").kind, "auth");
  assert.equal(explain("fatal: unable to access 'https://x/': Could not resolve host: x", "x").kind, "network");
  assert.equal(explain("fatal: unable to access 'https://x/': The requested URL returned error: 403", "x").kind, "auth");
  assert.match(explain("fatal: detected dubious ownership in repository at '/app'", "/app").text, /safe\.directory "\/app"/);
  assert.equal(explain("fatal: algo raro", "x").text, "algo raro");
});

describe("git: sincronização", () => {
  const bare = path.join(root, "loja.git");
  const local = path.join(root, "loja");
  const other = path.join(root, "outra");
  let server: http.Server;
  let restarted: string[][] = [];
  let watcher: InstanceType<typeof RepoWatcher>;
  let isPrivate = false;

  const apps = (): LinkApp[] => [{ key: "loja/api", cwd: local, status: "online" }, { key: "loja/parado", cwd: local, status: "stopped" }] as LinkApp[];
  const view = (): LinkRepo | undefined => watcher.read(apps())[0];
  const commit = async (folder: string, name: string, content: string, title: string) => {
    write(folder, name, content);
    await git(folder, "add", "-A");
    await git(folder, "commit", "-qm", title);
  };
  const publish = async (name: string, content: string, title: string) => {
    await commit(other, name, content, title);
    await git(other, "push", "-q");
  };
  const sync = async (options: Partial<SyncOptions> = {}) => {
    assert.deepEqual(await watcher.handle(local, { type: "sync", options: { ...ALL, ...options } }), []);
    await until("fim da sincronização", () => view()?.sync?.finishedAt !== undefined);
    return view()!;
  };
  const steps = (repo: LinkRepo) => repo.sync!.steps.map((s) => `${s.command}: ${s.status}`);

  before(async () => {
    server = http.createServer((req, res) => {
      const [pathname = "", query = ""] = req.url!.split("?");
      const expected = `Basic ${Buffer.from(`ana:${TOKEN}`).toString("base64")}`;
      if (isPrivate && req.headers.authorization !== expected) {
        res.writeHead(401, { "WWW-Authenticate": 'Basic realm="teste"' }).end();
        return;
      }
      const env = {
        ...process.env, GIT_PROJECT_ROOT: root, GIT_HTTP_EXPORT_ALL: "1", REMOTE_USER: "ana", PATH_INFO: pathname, QUERY_STRING: query,
        REQUEST_METHOD: req.method, CONTENT_TYPE: req.headers["content-type"] ?? "", HTTP_CONTENT_ENCODING: String(req.headers["content-encoding"] ?? ""), GIT_PROTOCOL: String(req.headers["git-protocol"] ?? ""),
      };
      const backend = spawn("git", ["http-backend"], { env });
      req.pipe(backend.stdin);
      const parts: Buffer[] = [];
      backend.stdout.on("data", (part: Buffer) => parts.push(part)).on("end", () => {
        const all = Buffer.concat(parts);
        const end = all.indexOf("\r\n\r\n");
        const headers = Object.fromEntries(all.subarray(0, end).toString().split("\r\n").map((line) => line.split(/: (.*)/).slice(0, 2)));
        res.writeHead(Number(headers.Status?.slice(0, 3) ?? 200), headers).end(all.subarray(end + 4));
      });
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    await git(root, "init", "-q", "--bare", bare);
    await git(bare, "config", "http.receivepack", "true");
    await git(root, "clone", "-q", bare, other);
    await commit(other, "package.json", JSON.stringify({ name: "loja", version: "1.0.0", scripts: { build: "node build.js" } }), "início");
    await commit(other, "build.js", `require("fs").writeFileSync("pronto.txt", "1"); console.log("compilado");`, "build");
    await commit(other, ".gitignore", "pronto.txt\nnode_modules\npackage-lock.json\n", "ignora");
    await git(other, "push", "-q", "-u", "origin", "master");
    await git(root, "clone", "-q", `http://127.0.0.1:${(server.address() as AddressInfo).port}/loja.git`, local);
  });
  after(async () => {
    server.closeAllConnections();
    server.close();
    await fs.promises.rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  });
  beforeEach(async () => {
    isPrivate = false;
    restarted = [];
    await git(local, "fetch", "-q");
    await git(local, "reset", "-q", "--hard", "origin/master");
    await git(other, "pull", "-q");
    fs.rmSync(path.join(local, "pronto.txt"), { force: true });
    watcher = new RepoWatcher(async (keys) => { restarted.push(keys); return []; }, () => {});
    await until("primeira leitura", () => view()?.checkedAt !== undefined || view()?.problem !== undefined);
  });

  test("em dia, não há o que baixar", async () => {
    const repo = view()!;
    assert.deepEqual([repo.root, repo.apps, repo.branch, repo.behind, repo.ahead, repo.canBuild], [local, ["loja/api", "loja/parado"], "master", 0, 0, true]);
    assert.deepEqual(steps(await sync()), ["git fetch origin: done", "git merge --ff-only origin/master: skipped"]);
    assert.deepEqual(restarted, [], "sem código novo, o app não reinicia");
  });

  test("baixa, compila e reinicia só o que estava rodando", async () => {
    await publish("a.txt", "1", "primeiro: ação");
    await publish("a.txt", "2", "segundo");
    assert.deepEqual(await watcher.handle(local, { type: "check" }), []);
    assert.equal(view()!.behind, 2);
    assert.deepEqual(view()!.incoming.map((c) => [c.title, c.author]), [["segundo", "Ana"], ["primeiro: ação", "Ana"]]);
    const repo = await sync();
    assert.equal(repo.sync!.problem, undefined);
    assert.deepEqual(steps(repo), ["git fetch origin: done", "git merge --ff-only origin/master: done", "npm run build: done", "pmx restart loja/api: done"], "as dependências não mudaram");
    assert.match(repo.sync!.steps[2]!.output, /compilado/);
    assert.deepEqual([repo.behind, repo.unfinished, restarted], [0, false, [["loja/api"]]]);
    assert.ok(fs.existsSync(path.join(local, "pronto.txt")));
  });

  test("se o build falha, não reinicia, e a próxima tentativa continua de onde parou", async () => {
    await publish("build.js", `console.error("quebrou"); process.exit(1);`, "quebra o build");
    const failed = await sync();
    assert.match(failed.sync!.problem!.text, /npm run build/);
    assert.match(failed.sync!.steps.at(-2)!.output, /quebrou/);
    assert.deepEqual([failed.sync!.steps.at(-1)!.status, failed.unfinished, failed.behind, restarted], ["skipped", true, 0, []]);
    await publish("build.js", `require("fs").writeFileSync("pronto.txt", "1"); console.log("compilado");`, "conserta");
    const fixed = await sync();
    assert.deepEqual([fixed.sync!.problem, fixed.unfinished, restarted], [undefined, false, [["loja/api"]]]);
  });

  test("instala as dependências só quando elas mudam", async () => {
    await publish("package.json", JSON.stringify({ name: "loja", version: "1.0.1", scripts: { build: "node build.js" } }), "versão");
    assert.ok(steps(await sync({ build: false, restart: false })).includes("npm install: done"));
  });

  test("não apaga alterações sem commit, e guarda se a pessoa pedir", async () => {
    write(local, "a.txt", "mudei aqui");
    await publish("a.txt", `novo ${Date.now()}`, "muda o mesmo arquivo");
    const refused = await sync();
    assert.match(refused.sync!.problem!.text, /alterações sem commit/);
    assert.equal(fs.readFileSync(path.join(local, "a.txt"), "utf8"), "mudei aqui");
    assert.equal(refused.changed, 1);
    const kept = await sync({ stash: true });
    assert.deepEqual([kept.sync!.problem, kept.changed, kept.behind], [undefined, 0, 0]);
    assert.match(await git(local, "stash", "list"), /Guardado pelo PMX/);
    await git(local, "stash", "drop");
  });

  test("envia os commits daqui, e não mexe em nada com commits dos dois lados", async () => {
    await commit(local, "b.txt", "1", "feito aqui");
    await watcher.handle(local, { type: "check" });
    assert.deepEqual([view()!.ahead, view()!.outgoing[0]!.title], [1, "feito aqui"]);
    await sync();
    assert.equal(view()!.ahead, 1, "só envia se for pedido");
    const sent = await sync({ push: true });
    assert.deepEqual([sent.sync!.problem, sent.ahead], [undefined, 0]);
    await git(other, "pull", "-q");

    await publish("c.txt", "1", "de lá");
    await commit(local, "d.txt", "1", "de cá");
    const head = await git(local, "rev-parse", "HEAD");
    assert.match((await sync({ push: true })).sync!.problem!.text, /dois lados/);
    assert.equal(await git(local, "rev-parse", "HEAD"), head);
  });

  test("em um repositório privado pede o token, que não aparece nem fica guardado sem pedir", async () => {
    isPrivate = true;
    const file = path.join(process.env.PMX_HOME!, "git.json");
    const refused = await sync();
    assert.equal(refused.sync!.problem!.kind, "auth");
    assert.deepEqual([refused.problem!.kind, refused.canLogin], ["auth", true]);
    assert.match((await watcher.handle(local, { type: "login", user: "ana", token: "errado", save: true }))[0]!, /recusou este token/);
    assert.ok(!fs.existsSync(file), "um token errado não é guardado");

    assert.deepEqual(await watcher.handle(local, { type: "login", user: "ana", token: TOKEN, save: false }), []);
    assert.ok(!fs.existsSync(file));
    assert.equal(view()!.problem, undefined);
    const done = await sync();
    assert.equal(done.sync!.problem, undefined);
    assert.ok(!JSON.stringify(done).includes(TOKEN));
    assert.ok(!(await git(local, "config", "--list")).includes(TOKEN), "o token não vai para a configuração do Git");

    assert.deepEqual(await watcher.handle(local, { type: "login", user: "ana", token: TOKEN, save: true }), []);
    assert.equal(view()!.savedLogin, true);
    if (process.platform !== "win32") assert.equal(fs.statSync(file).mode & 0o777, 0o600);
    await watcher.handle(local, { type: "forget-login" });
    assert.ok(!fs.existsSync(file));
    assert.equal((await sync()).sync!.problem!.kind, "auth");
  });

  test("ignora uma pasta que não faz parte do repositório em volta dela", async () => {
    const inner = path.join(local, "node_modules", "solto");
    fs.mkdirSync(inner, { recursive: true });
    const own = new RepoWatcher(async () => [], () => {});
    const both = [{ key: "a/dentro", cwd: local, status: "online" }, { key: "a/solto", cwd: inner, status: "online" }] as LinkApp[];
    await until("leitura", () => own.read(both).length > 0);
    assert.deepEqual(own.read(both).map((r) => r.apps), [["a/dentro"]]);
  });
});

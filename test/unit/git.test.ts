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
const { AnswerStore } = await import("../../src/agent/git/AnswerStore.ts");
const { explain, publicUrl } = await import("../../src/agent/git/remote.ts");

const TOKEN = "ghp_segredo123";
const ALL: SyncOptions = { stash: false, push: false, install: true, build: true, restart: true };
const execute = promisify(execFile);
/** Sem bloquear, porque o servidor do Git roda neste mesmo processo. */
const git = async (cwd: string, ...args: string[]) => (await execute("git", args, { cwd, timeout: 20_000 })).stdout.trim();
const write = (folder: string, name: string, content: string) => fs.writeFileSync(path.join(folder, name), content);

test("git: mostra o endereço https e ssh sem a senha", () => {
  assert.equal(publicUrl("https://ana:senha@github.com/ana/loja.git"), "https://github.com/ana/loja");
  assert.equal(publicUrl("git@github.com:ana/loja.git"), "https://github.com/ana/loja");
  assert.equal(publicUrl("ssh://git@git.exemplo.com:2222/ana/loja.git"), "https://git.exemplo.com/ana/loja");
  assert.equal(publicUrl("git@github-empresa:ana/loja.git"), "github-empresa:ana/loja", "um apelido do ssh não existe em https");
  assert.equal(publicUrl("C:\\repos\\loja.git"), "C:\\repos\\loja.git");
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
    assert.deepEqual([repo.root, repo.apps, repo.branch, repo.behind, repo.ahead], [local, ["loja/api", "loja/parado"], "master", 0, 0]);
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

  const undo = async (stash = false) => {
    assert.deepEqual(await watcher.handle(local, { type: "undo", stash }), []);
    await until("fim da volta", () => view()?.sync?.undo === true && view()!.sync!.finishedAt !== undefined);
    return view()!;
  };

  test("volta para a versão anterior com as mesmas etapas, e lembra disso depois de reiniciar", async () => {
    const before = await git(local, "rev-parse", "HEAD");
    await publish("v.txt", "2", "versão ruim");
    const updated = await sync();
    assert.deepEqual([updated.release!.to.title, updated.release!.done, updated.release!.undoneAt], ["versão ruim", true, undefined]);
    watcher = new RepoWatcher(async (keys) => { restarted.push(keys); return []; }, () => {});
    await until("o agente novo", () => view()?.release !== undefined && view()?.checkedAt !== undefined);
    const back = await undo();
    assert.deepEqual(steps(back), [`git reset --keep ${updated.release!.from.id}: done`, "npm run build: done", "pmx restart loja/api: done"]);
    assert.equal(await git(local, "rev-parse", "HEAD"), before);
    assert.deepEqual([back.behind, back.release!.held, back.unfinished, restarted.length], [1, true, false, 2]);
    assert.match((await watcher.handle(local, { type: "undo", stash: false }))[0]!, /versão anterior/);
    await publish("v.txt", "3", "conserto");
    await watcher.handle(local, { type: "check" });
    assert.deepEqual([view()!.behind, view()!.release!.held], [2, false], "commits novos voltam a ser notícia");
    assert.equal((await sync()).release!.to.title, "conserto");
  });

  test("na volta, não apaga alterações nem commits feitos no servidor", async () => {
    await publish("w.txt", "1", "arquivo");
    await publish("w.txt", "2", "muda o arquivo");
    await sync();
    await git(local, "reset", "-q", "--hard", "HEAD~1");
    await watcher.handle(local, { type: "check" });
    assert.equal(view()!.release, undefined, "o código mudou por fora");
    await sync();
    write(local, "w.txt", "mudei aqui");
    assert.match((await undo()).sync!.problem!.text, /alterações sem commit/);
    assert.equal(fs.readFileSync(path.join(local, "w.txt"), "utf8"), "mudei aqui");
    assert.equal((await undo(true)).sync!.problem, undefined);
    assert.equal(fs.readFileSync(path.join(local, "w.txt"), "utf8"), "1");
    await git(local, "stash", "drop");
    await sync();
    await commit(local, "x.txt", "1", "feito aqui");
    await undo();
    assert.match(view()!.sync!.problem!.text, /A pasta mudou/);
    assert.equal(await git(local, "log", "-1", "--format=%s"), "feito aqui");
  });

  test("uma atualização que quebrou no build também volta", async () => {
    await publish("build.js", `process.exit(1);`, "quebra o build");
    assert.equal((await sync()).unfinished, true);
    const back = await undo();
    assert.deepEqual([back.sync!.problem, back.unfinished, restarted], [undefined, false, [["loja/api"]]]);
    await publish("build.js", `require("fs").writeFileSync("pronto.txt", "1"); console.log("compilado");`, "conserta");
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

  /** Espera a pergunta seguinte e responde. Sem `value`, desiste. */
  const reply = async (expected: RegExp, value?: string, remember = false) => {
    await until(`pergunta ${expected}`, () => expected.test(view()?.sync?.question?.text ?? ""));
    const question = view()!.sync!.question!;
    assert.deepEqual(await watcher.handle(local, value ? { type: "answer", id: question.id, value, remember } : { type: "cancel" }), []);
    return question;
  };
  const connect = async () => {
    const before = view()?.sync?.startedAt;
    assert.deepEqual(await watcher.handle(local, { type: "connect" }), []);
    await until("começo", () => view()?.sync?.startedAt !== before);
  };
  const finished = async () => {
    await until("fim", () => view()?.sync?.finishedAt !== undefined);
    return view()!;
  };

  test("repassa as perguntas do Git, e a resposta não aparece nem fica guardada sem pedir", async () => {
    isPrivate = true;
    const file = path.join(process.env.PMX_HOME!, "git.json");
    await watcher.handle(local, { type: "check" });
    assert.deepEqual([view()!.problem!.kind, view()!.sync], ["auth", undefined], "sozinho, não pergunta nada");

    await connect();
    assert.equal((await reply(/^Username for 'http:/, "ana")).secret, false);
    assert.equal((await reply(/^Password for 'http:.*ana@/, "errado", true)).secret, true);
    assert.equal((await finished()).sync!.problem!.kind, "auth");
    assert.ok(!fs.existsSync(file), "uma senha errada não é guardada");

    await connect();
    await reply(/^Username/);
    assert.match((await finished()).sync!.problem!.text, /sem resposta/);
    assert.match((await watcher.handle(local, { type: "answer", id: "x", value: "y", remember: false }))[0]!, /não está mais/);

    await connect();
    await reply(/^Username/, "ana");
    await reply(/^Password/, TOKEN);
    const done = await finished();
    assert.deepEqual([done.sync!.problem, done.problem, done.sync!.fetchOnly], [undefined, undefined, true]);
    assert.ok(!JSON.stringify(done).includes(TOKEN));
    assert.ok(!fs.existsSync(file));
    assert.ok(!(await git(local, "config", "--list")).includes(TOKEN));
    assert.equal((await sync()).sync!.problem, undefined, "não pergunta de novo");
  });

  test("guarda a senha se a pessoa pedir, e pergunta outra vez quando ela deixa de valer", async () => {
    isPrivate = true;
    const file = path.join(process.env.PMX_HOME!, "git.json");
    await connect();
    await reply(/^Username/, "ana");
    await reply(/^Password/, TOKEN, true);
    assert.equal((await finished()).savedAnswers, true);
    if (process.platform !== "win32") assert.equal(fs.statSync(file).mode & 0o777, 0o600);
    watcher = new RepoWatcher(async () => [], () => {});
    await until("o agente novo entra sozinho", () => view()?.checkedAt !== undefined);

    const saved = fs.readFileSync(file, "utf8");
    fs.writeFileSync(file, saved.replace(TOKEN, "vencido"));
    watcher = new RepoWatcher(async () => [], () => {});
    await until("leitura", () => view() !== undefined);
    await connect();
    await reply(/^Username/, "ana");
    await reply(/^Password/, TOKEN);
    assert.equal((await finished()).sync!.problem, undefined);
    assert.ok(!fs.existsSync(file) || !fs.readFileSync(file, "utf8").includes("vencido"));
    await watcher.handle(local, { type: "forget" });
    assert.ok(!fs.existsSync(file));
  });

  test("sem acesso, só insiste depois que alguém usa o Git na pasta", async () => {
    isPrivate = true;
    await watcher.handle(local, { type: "check" });
    assert.equal(view()!.problem?.kind, "auth");
    isPrivate = false;
    // Uma pasta a mais faz ler tudo na hora, sem esperar os 30 segundos.
    const extra = path.join(root, "extra");
    const reread = async (folder: string) => {
      fs.mkdirSync(folder);
      const read = () => watcher.read([...apps(), { key: "loja/extra", cwd: folder, status: "online" } as LinkApp]);
      read();
      await until("fim da leitura", () => { read(); return !(watcher as unknown as { reading: boolean }).reading; });
      return read().find((r) => r.root === local)!;
    };
    const alone = await reread(extra);
    assert.equal(alone.problem?.kind, "auth", "a nossa própria busca não conta");
    // Com a senha digitada só no terminal: o PMX segue sem acesso, mas já sabe o que há de novo.
    await publish("terminal.txt", "1", "pelo terminal");
    // Sem o view(), que também dispararia uma leitura.
    await git(local, "fetch", "-q");
    isPrivate = true;
    const known = await reread(`${extra}3`);
    assert.deepEqual([known.problem?.kind, known.behind], ["auth", 1]);
    assert.ok(known.checkedAt! > alone.checkedAt!, "a busca de outra pessoa conta como conferido");
    isPrivate = false;
    await git(local, "pull", "-q");
    assert.equal((await reread(`${extra}2`)).problem, undefined);
  });

  test("uma senha que não serve para um projeto continua valendo no outro", () => {
    const store = new AnswerStore();
    store.set("a", { senha: "1" }, true);
    assert.equal(store.find("b", "senha"), "1");
    store.refuse("b", ["senha"]);
    assert.deepEqual([store.find("a", "senha"), store.find("b", "senha"), new AnswerStore().find("a", "senha")], ["1", undefined, "1"]);
    store.set("b", { senha: "2" }, false);
    assert.deepEqual([store.find("a", "senha"), store.find("b", "senha")], ["1", "2"]);
    store.refuse("a", ["senha"]);
    assert.deepEqual([store.find("a", "senha"), new AnswerStore().find("a", "senha")], [undefined, undefined]);
    store.forget("b");
    assert.ok(store.isEmpty);
  });

  test("com uma chave SSH, usa a do servidor e só pergunta a senha dela", async () => {
    // No lugar do ssh, um programa que pergunta como ele e roda o comando aqui mesmo.
    const ssh = path.join(root, "ssh.sh").replaceAll("\\", "/");
    fs.writeFileSync(ssh, `for last; do :; done\nanswer=$("$SSH_ASKPASS" "Enter passphrase for key '/root/.ssh/id_ed25519': ") || { echo "git@teste: Permission denied (publickey)." >&2; exit 255; }\n[ "$answer" = "abre te" ] || { echo "git@teste: Permission denied (publickey)." >&2; exit 255; }\neval "$last"\n`);
    const address = await git(local, "remote", "get-url", "origin");
    await git(local, "config", "core.sshCommand", `sh '${ssh}'`);
    await git(local, "config", "ssh.variant", "ssh");
    await git(local, "remote", "set-url", "origin", `git@teste.dev:${bare.replaceAll("\\", "/")}`);
    try {
      await publish("ssh.txt", "1", "veio por ssh");
      await connect();
      assert.equal((await reply(/^Enter passphrase for key/, "abre te")).secret, true);
      const repo = await finished();
      assert.deepEqual([repo.sync!.problem, repo.behind], [undefined, 1]);
      assert.equal((await sync({ build: false })).behind, 0);
    } finally {
      await git(local, "remote", "set-url", "origin", address);
      await git(local, "config", "--unset", "core.sshCommand");
      await git(local, "config", "--unset", "ssh.variant");
    }
  });

  test("ignora uma pasta que não faz parte do repositório em volta dela", async () => {
    const inner = path.join(local, "node_modules", "solto");
    fs.mkdirSync(inner, { recursive: true });
    const own = new RepoWatcher(async () => [], () => {});
    const both = [{ key: "a/dentro", cwd: local, status: "online" }, { key: "a/solto", cwd: inner, status: "online" }] as LinkApp[];
    await until("leitura", () => own.read(both).length > 0);
    assert.deepEqual(own.read(both).map((r) => r.apps), [["a/dentro"]]);
  });

  test("troca de ramo, instala o que mudou e volta ao ramo de antes", async () => {
    await git(other, "checkout", "-q", "-b", "novidade");
    await commit(other, "tela.txt", "nova", "tela nova");
    await git(other, "push", "-q", "-u", "origin", "novidade");
    await git(other, "checkout", "-q", "master");
    const branches = await watcher.branches(local);
    assert.deepEqual([branches[0]!.name, branches[0]!.title, branches.some((b) => b.name === "HEAD")], ["novidade", "tela nova", false]);
    const turn = async (branch: string) => {
      assert.deepEqual(await watcher.handle(local, { type: "switch", branch, options: ALL }), []);
      await until("fim da troca", () => view()?.sync?.finishedAt !== undefined);
      return view()!;
    };
    assert.match((await turn("--orphan")).sync!.problem!.text, /não existe mais/);

    const there = await turn("novidade");
    assert.equal(there.sync!.problem, undefined);
    assert.deepEqual([there.branch, there.behind, there.release!.fromBranch, there.release!.done, restarted], ["novidade", 0, "master", true, [["loja/api"]]]);
    assert.ok(fs.existsSync(path.join(local, "tela.txt")));

    assert.deepEqual(await watcher.handle(local, { type: "undo", stash: false }), []);
    await until("fim da volta", () => view()?.sync?.undo === true && view()?.sync?.finishedAt !== undefined);
    assert.deepEqual([view()!.sync!.problem, view()!.branch, view()!.release!.undoneAt !== undefined], [undefined, "master", true]);
    assert.ok(!fs.existsSync(path.join(local, "tela.txt")));

    // O ramo daqui ficou para trás: a troca também baixa o que há de novo nele.
    await git(other, "checkout", "-q", "novidade");
    await commit(other, "tela.txt", "nova 2", "tela nova 2");
    await git(other, "push", "-q");
    await git(other, "checkout", "-q", "master");
    assert.deepEqual([(await turn("novidade")).behind, fs.readFileSync(path.join(local, "tela.txt"), "utf8")], [0, "nova 2"]);
    write(local, "tela.txt", "mexido aqui");
    assert.match((await turn("master")).sync!.problem!.text, /alterações sem commit/);
    assert.deepEqual([view()!.branch, fs.readFileSync(path.join(local, "tela.txt"), "utf8")], ["novidade", "mexido aqui"], "nada se perde");
    await git(local, "checkout", "-qf", "master");
  });
});

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { after, before, describe, test } from "node:test";
import type { RepoRequest, SyncOptions } from "../../src/shared/link.ts";
import { Sandbox, until } from "../../test/e2e/Sandbox.ts";
import { readRepoRequest, readRepos } from "../server/live/readState.ts";
import type { NewToken } from "../shared/api.ts";
import { skip, TestPage, TestPanel } from "./TestPanel.ts";

const KEY = "loja-virtual/api";
const OPTIONS: SyncOptions = { stash: false, push: false, install: false, build: false, restart: true };

test("repositórios: confere o que vem da máquina e da página", () => {
  const release = { from: { id: "a" }, to: { id: "b" }, at: 5, done: true };
  assert.deepEqual(readRepos([release, { ...release, at: 9e15 }, { ...release, from: null }].map((r) => ({ root: "/x", release: r }))).map((r) => r.release?.at), [5, undefined, undefined]);
  assert.deepEqual(readRepoRequest({ type: "undo", stash: 1, root: "/" }), { type: "undo", stash: false });
  assert.deepEqual(readRepos([{ root: "/loja", apps: ["loja/api", "../x"], behind: -3, incoming: [{ id: "a", title: 5 }], sync: { steps: [{ status: "inventado" }] } }, { apps: [] }, null]).map((r) => [r.root, r.apps, r.behind, r.incoming, r.sync?.steps[0]?.status]),
    [["/loja", ["loja/api"], 0, [{ id: "a", title: "", author: "", at: 0 }], "waiting"]]);
  assert.deepEqual(readRepos(undefined), [], "um PMX antigo não envia nada");
  assert.deepEqual(readRepoRequest({ type: "sync", options: { ...OPTIONS, command: "rm -rf /" } }), { type: "sync", options: OPTIONS });
  for (const wrong of [null, { type: "exec" }, { type: "sync" }, { type: "answer", id: "a", value: "" }, { type: "answer", id: "a", value: "ana\nhost=x" }]) assert.equal(readRepoRequest(wrong), undefined);
});

describe("sincronização pelo painel", { skip }, () => {
  const panel = new TestPanel();
  const box = new Sandbox();
  const other = path.join(box.root, "outra");
  const alerts: string[] = [];
  const webhook = http.createServer((req, res) => {
    let body = "";
    req.on("data", (part) => (body += part)).on("end", () => { alerts.push(JSON.parse(body).text); res.end(); });
  });
  let cookie = "";
  let machine: NewToken;
  let page: TestPage;
  let last = 0;
  const git = (cwd: string, ...args: string[]) => execFileSync("git", ["-c", "user.name=Ana", "-c", "user.email=ana@teste.dev", "-c", "core.autocrlf=false", ...args], { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  const publish = (title: string) => {
    fs.writeFileSync(path.join(other, "novo.txt"), title);
    git(other, "add", "-A");
    git(other, "commit", "-qm", title);
    git(other, "push", "-q");
  };
  const repo = () => page.machine(machine.id)?.repos[0];
  const ask = async (request: RepoRequest, root = repo()!.root) => {
    const id = `g${++last}`;
    page.send({ type: "repo", id, machineId: machine.id, root, request });
    await until("resposta", () => page.result(id) !== undefined);
    return page.result(id)!;
  };

  before(async () => {
    await Promise.all([panel.open(), box.open(), new Promise<void>((resolve) => webhook.listen(0, "127.0.0.1", resolve))]);
    fs.writeFileSync(path.join(box.project, ".gitignore"), "*.pid\n");
    git(box.root, "init", "-q", "--bare", "-b", "master", "loja.git");
    git(box.project, "init", "-q", "-b", "master");
    git(box.project, "add", "-A");
    git(box.project, "commit", "-qm", "início");
    git(box.project, "remote", "add", "origin", path.join(box.root, "loja.git"));
    git(box.project, "push", "-q", "-u", "origin", "master");
    git(box.root, "clone", "-q", "loja.git", other);
    cookie = await panel.signUp();
    const settings = (await panel.request("GET", "/api/alerts", { cookie })).body;
    assert.equal(settings.outdated, true);
    const saved = await panel.request("PUT", "/api/alerts", { cookie, body: { ...settings, webhookUrl: `http://127.0.0.1:${(webhook.address() as AddressInfo).port}/` } });
    assert.equal(saved.status, 200);
    await box.upApiFresh();
    machine = (await panel.request("POST", "/api/machines", { cookie, body: { name: "Notebook" } })).body;
    const linked = await box.pmx("link", panel.url, machine.token);
    assert.equal(linked.code, 0, linked.out);
    page = new TestPage(panel, cookie);
    await until("repositório na página", () => repo()?.checkedAt !== undefined);
  });
  after(async () => {
    page?.socket.terminate();
    webhook.close();
    await Promise.all([panel.close(), box.close()]);
  });

  test("a página mostra os commits novos, e o aviso sai uma vez", async () => {
    assert.deepEqual([repo()!.apps, repo()!.branch, repo()!.behind], [[KEY], "master", 0]);
    publish("corrige o frete");
    assert.deepEqual(await ask({ type: "check" }), []);
    assert.deepEqual([repo()!.behind, repo()!.incoming[0]!.title], [1, "corrige o frete"]);
    await until("aviso", () => alerts.length > 0);
    assert.match(alerts[0]!, /\[Notebook\] loja-virtual: 1 commit novo em master .*corrige o frete \(Ana\)/);
    await ask({ type: "check" });
    assert.equal(alerts.length, 1);
  });

  test("sincroniza, reinicia o app e registra quem fez", async () => {
    const started = page.machine(machine.id)!.apps[0]!.startedAt!;
    assert.deepEqual(await ask({ type: "sync", options: OPTIONS }), []);
    await until("fim", () => repo()?.sync?.finishedAt !== undefined);
    assert.equal(repo()!.sync!.problem, undefined);
    assert.deepEqual(repo()!.sync!.steps.map((s) => s.status), ["done", "done", "done"]);
    assert.equal(repo()!.behind, 0);
    assert.equal(fs.readFileSync(path.join(box.project, "novo.txt"), "utf8"), "corrige o frete");
    await until("app reiniciado", () => page.machine(machine.id)!.apps[0]!.status === "online" && page.machine(machine.id)!.apps[0]!.startedAt! > started);
    const [row] = (await panel.request("GET", "/api/activity", { cookie })).body;
    assert.deepEqual([row.action, row.key, row.detail, row.user], ["sync", KEY, "master: 1 para baixar", "Ana"]);
  });

  test("acompanha a atualização, avisa se piorou e volta para a versão anterior", async () => {
    const info = () => page.machine(machine.id)!.releases[0];
    await until("acompanhamento", () => info()?.status === "watching");
    assert.deepEqual([info()!.apps, info()!.to.title, info()!.reasons], [[KEY], "corrige o frete", []]);
    alerts.length = 0;
    process.kill(box.readPid("server.pid"), "SIGKILL");
    await until("piora", () => info()?.status === "bad");
    assert.match(info()!.reasons[0]!, /^loja-virtual\/api caiu 1 vez$/);
    await until("aviso da piora", () => alerts.some((a) => a.includes("piorou")));
    assert.match(alerts.find((a) => a.includes("piorou"))!, /loja-virtual piorou depois da atualização .*corrige o frete.*caiu 1 vez.*voltar à versão/);
    assert.deepEqual(await ask({ type: "undo", stash: false }), []);
    await until("volta", () => info()?.undoneAt !== undefined);
    assert.ok(!fs.existsSync(path.join(box.project, "novo.txt")));
    assert.deepEqual([repo()!.behind, repo()!.release!.held], [1, true]);
    assert.ok(!alerts.some((a) => a.includes("para sincronizar")), "o commit que a pessoa tirou não é novidade");
    const [row] = (await panel.request("GET", "/api/activity", { cookie })).body;
    assert.equal(row.action, "undo");
    const { releases } = (await panel.request("GET", `/api/machines/${machine.id}/history?range=1h&key=${encodeURIComponent(KEY)}`, { cookie })).body;
    assert.deepEqual(releases.map((r: { undoneAt?: number }) => r.undoneAt !== undefined), [true]);
    assert.match((await ask({ type: "undo", stash: false }))[0]!, /versão anterior/);
  });

  test("só aceita pastas que a máquina mostrou e pedidos conhecidos", async () => {
    assert.match((await ask({ type: "check" }, box.root))[0]!, /não está mais ligado/);
    assert.match((await ask({ type: "exec" } as never))[0]!, /inválido/);
  });
});

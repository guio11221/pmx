import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { after, before, describe, test } from "node:test";
import type { ProjectRequest, RepoRequest, SyncOptions } from "../../src/shared/link.ts";
import { Sandbox, until } from "../../test/e2e/Sandbox.ts";
import { readProjectRequest, readRepoRequest, readSetup } from "../server/live/readState.ts";
import { TERMINAL_LOCKED, type NewToken } from "../shared/api.ts";
import { skip, TestPage, TestPanel } from "./TestPanel.ts";

const OPTIONS: SyncOptions = { stash: false, push: false, install: false, build: false, restart: true };

test("projetos: só passam pedidos conhecidos, e nada é cortado", () => {
  assert.deepEqual(readProjectRequest({ type: "clone", url: "ana/loja", folder: "/srv/loja", run: "x" }), { type: "clone", url: "ana/loja", folder: "/srv/loja", branch: undefined });
  assert.deepEqual(readProjectRequest({ type: "remove", project: "loja" }), { type: "remove", project: "loja", folder: undefined });
  for (const wrong of [
    null, { type: "exec" }, { type: "clone", url: "ana/loja" }, { type: "clone", url: "a\nb", folder: "/x" }, { type: "clone", url: "ana/loja", folder: "/x", branch: 5 },
    { type: "remove", project: "../x" }, { type: "remove", project: "all/x" }, { type: "remove", project: "loja", folder: "" }, { type: "remove", project: "loja", folder: 1 },
    { type: "install", apps: [] }, { type: "install", id: "a", apps: [{ name: "a", command: "x".repeat(3000) }] }, { type: "answer", id: "a", value: "x\ny" }, { type: "close" },
  ]) assert.equal(readProjectRequest(wrong), undefined, JSON.stringify(wrong)?.slice(0, 80));
  assert.equal(readRepoRequest({ type: "switch", branch: "a b", options: OPTIONS }), undefined);
  assert.equal(readSetup({ stage: "inventado", sync: {} }), undefined);
  assert.equal(readSetup(undefined), undefined, "um PMX antigo não envia nada");
});

describe("projetos pelo painel", { skip }, () => {
  const panel = new TestPanel();
  const box = new Sandbox();
  const folder = path.join(box.root, "srv", "site");
  const source = path.join(box.root, "site.git");
  let cookie = "";
  let machine: NewToken;
  let page: TestPage;
  let last = 0;
  const git = (...args: string[]) => execFileSync("git", ["-c", "user.name=Ana", "-c", "user.email=ana@teste.dev", ...args], { cwd: source, stdio: ["ignore", "pipe", "pipe"] });
  const reply = async (message: (id: string) => object) => {
    const id = `p${++last}`;
    page.send(message(id) as never);
    await until("resposta", () => page.result(id) !== undefined, 60_000);
    return page.messages.find((m) => m.type === "result" && m.id === id) as { errors: string[]; output?: string };
  };
  const ask = async (request: ProjectRequest) => (await reply((id) => ({ type: "project", id, machineId: machine.id, request }))).errors;
  const info = () => page.machine(machine.id)!;
  const app = () => info().apps.find((a) => a.key === "site/web");

  before(async () => {
    // O endereço leva a um repositório daqui: nada sai para a rede. O agente recebe este ambiente.
    process.env.GIT_CONFIG_GLOBAL = path.join(box.root, "gitconfig");
    fs.writeFileSync(process.env.GIT_CONFIG_GLOBAL, `[url "${box.root.replaceAll("\\", "/")}/"]\n\tinsteadOf = https://git.teste/ana/\n`);
    await Promise.all([panel.open(), box.open()]);
    fs.mkdirSync(source);
    git("init", "-q", "-b", "master");
    fs.writeFileSync(path.join(source, "package.json"), JSON.stringify({ scripts: { start: "node web.js", build: "node -e \"require('fs').writeFileSync('pronto','1')\"" } }));
    fs.writeFileSync(path.join(source, "web.js"), `console.log("versao 1"); setInterval(() => {}, 1000);`);
    git("add", "-A"); git("commit", "-qm", "início");
    git("checkout", "-q", "-b", "novidade");
    fs.writeFileSync(path.join(source, "web.js"), `console.log("versao 2"); setInterval(() => {}, 1000);`);
    git("commit", "-qam", "versão 2"); git("checkout", "-q", "master");
    cookie = await panel.signUp();
    machine = (await panel.request("POST", "/api/machines", { cookie, body: { name: "Servidor" } })).body;
    const [, , url, token] = machine.command.split(" ");
    await box.upApiFresh();
    assert.equal((await box.pmx("link", url!, token!)).code, 0);
    page = new TestPage(panel, cookie);
    await until("máquina", () => page.machine(machine.id)?.terminal?.projects === true);
  });
  after(async () => {
    page?.socket.terminate();
    await Promise.all([panel.close(), box.close()]);
  });

  test("exige a permissão do servidor e a senha confirmada", async () => {
    const request: ProjectRequest = { type: "clone", url: "https://git.teste/ana/site.git", folder };
    assert.match((await ask(request))[0]!, /pmx link --terminal/);
    assert.equal((await box.pmx("link", "--terminal")).code, 0);
    await until("liberado", () => page.machine(machine.id)?.terminal?.enabled === true);
    assert.deepEqual(await ask(request), [TERMINAL_LOCKED]);
    assert.deepEqual(await ask({ type: "remove", project: "loja-virtual" }), [TERMINAL_LOCKED]);
    assert.equal(fs.existsSync(folder), false);
    assert.equal((await panel.request("POST", "/api/terminal/unlock", { cookie, body: { password: "senha-de-teste" } })).status, 200);
  });

  test("do endereço ao app no ar", async () => {
    assert.deepEqual(await ask({ type: "clone", url: "https://git.teste/ana/site.git", folder }), []);
    await until("baixado", () => info().setup?.stage === "review" && info().setup!.sync.finishedAt !== undefined);
    const setup = info().setup!;
    assert.deepEqual([setup.plan!.name, setup.plan!.apps[0]!.command, setup.plan!.build], ["site", "npm run start", true]);
    assert.deepEqual(await ask({ type: "install", id: setup.id, name: "site", apps: [{ name: "web", command: "npm run start" }], install: false, build: true }), []);
    await until("no ar", () => info().setup?.stage === "done" && app()?.status === "online", 60_000);
    assert.ok(fs.existsSync(path.join(folder, "pronto")));
    assert.equal(info().projects.find((p) => p.name === "site")?.folder, folder);
    assert.deepEqual(await ask({ type: "close", id: setup.id }), []);
    await until("fechado", () => info().setup === undefined);
  });

  test("troca de ramo e reinicia com o código dele", async () => {
    await until("repositório", () => info().repos.some((r) => r.root === folder && r.branch === "master"), 60_000);
    const repo = (request: RepoRequest) => reply((id) => ({ type: "repo", id, machineId: machine.id, root: folder, request }));
    const { output } = await repo({ type: "branches" });
    assert.deepEqual((JSON.parse(output!) as Array<{ name: string }>).map((b) => b.name).sort(), ["master", "novidade"]);
    assert.deepEqual((await repo({ type: "switch", branch: "novidade", options: OPTIONS })).errors, []);
    await until("trocado", () => { const r = info().repos.find((r) => r.root === folder); return r?.branch === "novidade" && r.sync?.finishedAt !== undefined; }, 60_000);
    assert.equal(info().repos.find((r) => r.root === folder)!.release!.fromBranch, "master");
    const log = path.join(box.home, "logs", "site", "web-out.log");
    await until("código novo", () => fs.readFileSync(log, "utf8").includes("versao 2"));
  });

  test("remove com a pasta, e registra quem fez", async () => {
    assert.deepEqual(await ask({ type: "remove", project: "site", folder }), []);
    await until("removido", () => app() === undefined && !fs.existsSync(folder));
    assert.ok(info().apps.some((a) => a.key === "loja-virtual/api"), "o outro projeto continua");
    const rows = (await panel.request("GET", `/api/activity?machineId=${machine.id}`, { cookie })).body as Array<{ action: string }>;
    assert.deepEqual(rows.map((r) => r.action).filter((a) => /project|switch/.test(a)), ["project-remove", "switch", "project-install", "project-clone"]);
  });
});

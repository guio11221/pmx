import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { text } from "node:stream/consumers";
import { after, before, describe, test } from "node:test";
import { Sandbox, until } from "../../test/e2e/Sandbox.ts";
import { IssueStore } from "../server/live/IssueStore.ts";
import { Recorder } from "../server/live/Recorder.ts";
import type { AlertSettings, AppHours, IssueInfo, NewToken } from "../shared/api.ts";
import { deviceKey, skip, TestPage, TestPanel } from "./TestPanel.ts";

describe("problemas e avisos", { skip }, () => {
  const panel = new TestPanel();
  const box = new Sandbox();
  const received: string[] = [];
  const hook = http.createServer(async (req, res) => {
    received.push((JSON.parse(await text(req)) as { text: string }).text);
    res.end();
  });
  let hookUrl = "";
  let cookie = "";
  let machine: NewToken;
  let page: TestPage;

  before(async () => {
    await Promise.all([panel.open(), box.open(), new Promise<void>((r) => hook.listen(0, "127.0.0.1", r))]);
    hookUrl = `http://127.0.0.1:${(hook.address() as AddressInfo).port}/segredo`;
    cookie = await panel.signUp();
    machine = (await panel.request("POST", "/api/machines", { cookie, body: { name: "Notebook" } })).body;
    page = new TestPage(panel, cookie);
  });
  after(async () => {
    page?.socket.terminate();
    hook.close();
    await Promise.all([panel.close(), box.close()]);
  });
  const issues = async (status = "open"): Promise<IssueInfo[]> => (await panel.request("GET", `/api/issues?status=${status}`, { cookie })).body;

  test("o webhook é salvo, conferido e testado", async () => {
    const { body: defaults } = await panel.request("GET", "/api/alerts", { cookie });
    const save = (part: Partial<AlertSettings>) => panel.request("PUT", "/api/alerts", { cookie, body: { ...defaults, ...part } });
    assert.equal((await panel.request("POST", "/api/alerts/test", { cookie })).status, 400);
    assert.equal((await save({ webhookUrl: "file:///c:/x" })).status, 400);
    assert.equal((await save({ offlineSeconds: 1 })).status, 400);
    assert.equal((await save({ webhookUrl: hookUrl })).body.webhookUrl, hookUrl);
    assert.equal((await panel.request("POST", "/api/alerts/test", { cookie })).status, 200);
    assert.match(received[0]!, /Teste do PMX/);
  });

  test("um erro no log de um app vira um problema, com aviso, e a máquina mostra seus dados", async () => {
    fs.writeFileSync(path.join(box.project, "erro.js"), `let n = 40;
const boom = () => console.error(new RangeError("pedido " + ++n + " inválido"));
setInterval(() => { console.log("antes"); boom(); console.log("depois"); }, 400);`);
    const [, , url, token] = machine.command.split(" ");
    assert.equal((await box.pmx("link", url!, token!)).code, 0);
    assert.equal((await box.pmx("start", "node erro.js", "--name", "ruim")).code, 0);
    await until("problema somado", async () => ((await issues()).find((i) => i.kind === "error")?.count ?? 0) > 3);

    const found = (await issues()).filter((i) => i.kind === "error");
    assert.equal(found.length, 1, "o número do pedido não separa os erros");
    assert.match(found[0]!.title, /^RangeError: pedido \d+ inválido$/);
    assert.match(found[0]!.source!, /erro\.js:2$/);
    const { body } = await panel.request("GET", `/api/issues/${found[0]!.id}`, { cookie });
    assert.match(body.stack, /at boom/);
    assert.ok(page.messages.some((m) => m.type === "issues"));
    await until("aviso", () => received.some((t) => /^\[Notebook\] Erro novo em loja-virtual\/ruim: RangeError/.test(t)));
    assert.equal(received.filter((t) => t.includes("Erro novo")).length, 1);
    assert.ok(page.machine(machine.id)!.system!.totalMemoryBytes > 1e9);
    await until("discos", () => (page.machine(machine.id)!.system!.disks?.length ?? 0) > 0);

    const { body: hours } = await panel.request("GET", "/api/hours?days=1", { cookie });
    assert.ok((hours as AppHours[])[0]!.hours.at(-1)!.errors > 3);
  });

  test("resolvido volta se acontecer de novo; ignorado, não", async () => {
    const [{ id }] = (await issues()).filter((i) => i.kind === "error") as [IssueInfo];
    const mark = (status: string) => panel.request("POST", "/api/issues/status", { cookie, body: { ids: [id], status } });
    await mark("resolved");
    await until("reaberto", async () => (await issues()).some((i) => i.id === id));
    await mark("ignored");
    const { count } = (await issues("ignored"))[0]!;
    await until("segue contando", async () => (await issues("ignored"))[0]!.count > count);
    await box.pmx("stop", "ruim");
  });

  test("uma queda também é um problema, e o log de vários apps chega junto", async () => {
    await box.addApi();
    await box.pmx("start", "node cai.js", "--name", "cai");
    await until("queda", async () => (await issues()).some((i) => i.kind === "crash" && i.key === "loja-virtual/cai"));
    await until("aviso da queda", () => received.some((t) => t.includes("loja-virtual/cai")));
    await until("apps na página", () => (page.machine(machine.id)?.apps.length ?? 0) === 3);
    const targets = ["ruim", "cai"].map((name) => ({ machineId: machine.id, key: `loja-virtual/${name}` }));
    page.send({ type: "logs", targets });
    await until("os dois logs", () => page.logLines().includes("quebrei") && page.logLines().includes("antes"));
    // Outra página, com o log já aberto na primeira, também precisa receber as linhas antigas.
    const second = new TestPage(panel, cookie);
    await second.opened();
    second.send({ type: "logs", targets });
    await until("linhas antigas na segunda", () => second.logLines().includes("antes"));
    second.socket.terminate();
  });

  test("pmx link --restart reconecta sem parar os apps", async () => {
    await box.pmx("stop", "cai"); // Entre uma queda e outra, a situação dele mudaria sozinha.
    fs.writeFileSync(path.join(box.project, "firme.js"), "setInterval(() => {}, 1000)");
    await box.pmx("start", "node firme.js", "--name", "firme");
    const statuses = async () => (await box.pmx("list")).out.match(/rodando|parado|erro/g);
    const before = await statuses();
    assert.ok(before!.includes("rodando"));
    assert.match((await box.pmx("link", "--restart")).out, /Conectada/);
    assert.deepEqual(await statuses(), before);
    assert.equal((await box.pmx("link", "--restart", "http://localhost:1")).code, 1);
    await box.pmx("delete", "firme");
  });

  test("os problemas de uma pessoa não aparecem para outra", async () => {
    const { hashSecret } = await import("../server/auth/secrets.ts");
    const other = await panel.db.user.create({ data: { name: "Bia", email: "bia@teste.dev", passwordHash: "x" } });
    await panel.db.session.create({ data: { tokenHash: hashSecret("bia"), deviceKey, userId: other.id, expiresAt: new Date(Date.now() + 60_000) } });
    const theirs = { cookie: "pmx_session=bia" };
    const [mine] = await issues();
    assert.deepEqual((await panel.request("GET", "/api/issues?status=open", theirs)).body, []);
    assert.deepEqual((await panel.request("GET", "/api/hours?days=7", theirs)).body, []);
    assert.equal((await panel.request("GET", `/api/issues/${mine!.id}`, theirs)).status, 404);
    await panel.request("POST", "/api/issues/status", { ...theirs, body: { ids: [mine!.id], status: "resolved" } });
    assert.ok((await issues()).some((i) => i.id === mine!.id));
    assert.equal((await panel.request("GET", "/api/alerts", theirs)).body.webhookUrl, undefined);
  });

  test("um evento antigo não reabre um problema resolvido", async () => {
    const recorder = new Recorder(panel.db, (e) => assert.fail(String(e)));
    const store = new IssueStore(panel.db, recorder);
    const crash = (at: number) => store.addEvents(machine.id, [{ app: "loja-virtual/velho", type: "crashed", at, detail: "saiu com código 1" }]);
    const now = Date.now();
    const [issue] = await crash(now);
    await panel.db.issue.update({ where: { id: issue!.id }, data: { status: "resolved" } });
    assert.deepEqual(await crash(now - 5000), []);
    assert.equal((await crash(now + 5000)).length, 1);
    await recorder.close();
  });
});

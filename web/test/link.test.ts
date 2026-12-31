import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { after, before, describe, test } from "node:test";
import { WebSocket } from "ws";
import { LINK_PROTOCOL } from "../../src/shared/link.ts";
import { Sandbox, until } from "../../test/e2e/Sandbox.ts";
import { Recorder } from "../server/live/Recorder.ts";
import { readApps } from "../server/live/readState.ts";
import type { NewToken } from "../shared/api.ts";
import { deviceKey, skip, TestPage, TestPanel } from "./TestPanel.ts";

const KEY = "loja-virtual/api";

describe("conexão com o PMX", { skip }, () => {
  const panel = new TestPanel();
  const box = new Sandbox();
  let cookie = "";
  let machine: NewToken;
  let page: TestPage;
  before(async () => {
    await Promise.all([panel.open(), box.open()]);
    fs.appendFileSync(path.join(box.project, "server.js"), `\npmx.metric("fila", 7); pmx.action("limpar", () => "limpo: ação");`);
    cookie = await panel.signUp();
    await box.addApi();
  });
  after(async () => {
    page?.socket.terminate();
    await Promise.all([panel.close(), box.close()]);
  });
  const createMachine = async (name: string): Promise<NewToken> => (await panel.request("POST", "/api/machines", { cookie, body: { name } })).body;

  test("pmx link recusa um token errado e um endereço sem https", async () => {
    const wrong = await box.pmx("link", panel.url, "pmx_errado");
    assert.equal(wrong.code, 1);
    assert.match(wrong.out, /recusou o token/);
    assert.match((await box.pmx("link")).out, /não está conectada/);
    assert.match((await box.pmx("link", "http://painel.exemplo.com", "x")).out, /https/);
  });

  test("pmx link conecta com o comando que o painel mostra", async () => {
    machine = await createMachine("Notebook");
    const [, , url, token] = machine.command.split(" ");
    const linked = await box.pmx("link", url!, token!);
    assert.equal(linked.code, 0, linked.out);
    assert.match(linked.out, /como Notebook/);
    assert.match((await box.pmx("link")).out, /Conectada/);
    const saved = await panel.db.machine.findFirstOrThrow();
    assert.ok(!JSON.stringify(saved).includes(token!), "o banco não guarda o token");
  });

  test("a página inicia e para o app, com a situação e o log ao vivo", async () => {
    page = new TestPage(panel, cookie);
    await until("app na página", () => page.machine(machine.id)?.apps[0]?.status === "stopped");
    page.send({ type: "logs", targets: [{ machineId: machine.id, key: KEY }] });
    page.send({ type: "action", id: "1", machineId: machine.id, method: "start", keys: [KEY] });
    await until("resposta", () => page.result("1") !== undefined);
    assert.deepEqual(page.result("1"), []);
    assert.equal(page.machine(machine.id)!.apps[0]!.status, "online");
    await until("log ao vivo", () => page.logLines().includes("no ar: ação") && page.logLines().includes("tique"));
    await until("porta", () => page.machine(machine.id)!.apps[0]!.ports.includes(box.port));
    assert.equal(page.machine(machine.id)!.ip, "127.0.0.1", "de onde ela se conectou");
    assert.ok(!("config" in page.machine(machine.id)!.apps[0]!), "a configuração pode ter senhas");

    page.send({ type: "action", id: "2", machineId: machine.id, method: "stop", keys: ["loja-virtual/outro"] });
    await until("recusa", () => page.result("2") !== undefined);
    assert.match(page.result("2")![0]!, /não encontrado/);
  });

  test("a página vê o app por dentro e executa só o que ele oferece", async () => {
    const inside = () => page.machine(machine.id)!.apps[0]!.inside;
    await until("módulo", () => inside()?.actions.includes("limpar") === true);
    assert.deepEqual(inside()!.metrics.map(({ name, value }) => [name, value]), [["fila", 7]]);
    const run = (id: string, name: string) => page.send({ type: "run", id, machineId: machine.id, key: KEY, run: { type: "action", name } });
    run("r1", "limpar");
    run("r2", "formatar");
    const answer = (id: string) => page.messages.find((m) => m.type === "result" && m.id === id);
    await until("respostas", () => answer("r1") !== undefined && answer("r2") !== undefined);
    assert.deepEqual(answer("r1"), { type: "result", id: "r1", errors: [], output: "limpo: ação" });
    assert.match(page.result("r2")![0]!, /não oferece/);
    page.send({ type: "run", id: "r3", machineId: machine.id, key: KEY, run: { type: "profile", kind: "cpu" } });
    await until("perfil", () => answer("r3") !== undefined);
    assert.deepEqual(page.result("r3"), []);
  });

  test("a página muda as configurações, lê os arquivos de log e deixa registrado quem fez", async () => {
    let last = 0;
    const manage = async (request: unknown, key = KEY) => {
      const id = `m${++last}`;
      page.send({ type: "manage", id, machineId: machine.id, key, manage: request } as never);
      await until("resposta", () => page.result(id) !== undefined);
      return page.messages.find((m) => m.type === "result" && m.id === id) as { errors: string[]; output?: string };
    };
    const settings = page.machine(machine.id)!.apps[0]!.settings!;
    assert.equal(settings.autorestart, true);
    assert.deepEqual((await manage({ type: "settings", settings: { ...settings, maxMemory: "700M" } })).errors, []);
    await until("valendo", () => page.machine(machine.id)!.apps[0]!.maxMemoryBytes === 700 * 1024 ** 2);
    assert.match((await manage({ type: "settings", settings: { ...settings, restartAt: "99:99" } })).errors[0]!, /restartAt/);
    const found = JSON.parse((await manage({ type: "search-logs", query: "no ar", onlyErrors: false, skip: 0 })).output!);
    assert.ok(found.matches.length > 0);
    const limits = { megabytes: 20, copies: 3, days: 30 };
    assert.deepEqual((await manage({ type: "set-log-limits", limits })).errors, []);
    assert.deepEqual(JSON.parse((await manage({ type: "log-limits" })).output!), { ...limits, applied: true });
    assert.match((await manage({ type: "set-log-limits", limits: null })).errors[0]!, /inválido/);
    assert.match((await manage({ type: "delete-log", name: "../../link.json" })).errors[0]!, /não existe/);
    assert.match((await manage({ type: "kill-process", pid: process.pid })).errors[0]!, /não é mais deste app/);
    for (const wrong of [{ type: "formatar" }, null, { type: "settings" }]) assert.match((await manage(wrong)).errors[0]!, /inválido/);
    assert.match((await manage({ type: "reset" }, "loja-virtual/outro")).errors[0]!, /não encontrado/);

    const rows = (await panel.request("GET", `/api/activity?machineId=${machine.id}&key=${KEY}`, { cookie })).body;
    assert.deepEqual(rows.map((a: { action: string }) => a.action).reverse(), ["start", "action", "profile", "settings", "settings", "set-log-limits", "delete-log", "kill-process"], "consultas e recusas do painel não entram");
    assert.equal(rows.at(-4).detail, "limite de memória: 700M");
    assert.ok(rows[0].problem && rows[0].user && !rows.at(-4).problem);
  });

  test("os eventos vão para o banco sem repetir, e o histórico os devolve", async () => {
    await until("evento gravado", async () => (await panel.db.event.count({ where: { type: "started" } })) > 0);
    const folder = page.machine(machine.id)!.apps[0]!.cwd;
    assert.ok(folder);
    await box.pmx("kill"); // Também encerra o agente.
    await until("desconectou", () => page.machine(machine.id)?.online === false);
    assert.deepEqual(page.machine(machine.id)!.apps.map(({ key, off, status, cwd }) => ({ key, off, status, cwd })), [{ key: KEY, off: true, status: "stopped", cwd: folder }], "o app continua na lista, desligado e com a pasta");
    await box.pmx("list"); // Reabre o daemon e, com ele, o agente.
    await until("reconectou", () => page.machine(machine.id)?.online === true && page.machine(machine.id)!.events.length > 0);
    assert.ok(page.machine(machine.id)!.apps.every((app) => !app.off));
    await until("parada gravada", async () => (await panel.db.event.count({ where: { type: "stopped" } })) > 0);
    // O app que volta com o daemon grava mais um evento, que chega ao banco um pouco depois do arquivo.
    const recordedNow = () => fs.readFileSync(path.join(box.home, "events.jsonl"), "utf8").trim().split("\n").length;
    await until("tudo gravado", async () => (await panel.db.event.count()) >= recordedNow());
    const recorded = recordedNow();
    const events = await panel.db.event.findMany();
    assert.equal(events.length, recorded, "os antigos não foram duplicados");
    const history = await panel.request("GET", `/api/machines/${machine.id}/history?key=${KEY}&range=1h`, { cookie });
    assert.equal(history.body.events.length, events.length);
    assert.equal((await panel.request("GET", `/api/machines/${machine.id}/history?key=${KEY}&range=2h`, { cookie })).status, 400);
  });

  test("uma pessoa não vê nem controla as máquinas de outra", async () => {
    const { hashSecret } = await import("../server/auth/secrets.ts");
    const other = await panel.db.user.create({ data: { name: "Bia", email: "bia@teste.dev", passwordHash: "x" } });
    await panel.db.session.create({ data: { tokenHash: hashSecret("bia"), deviceKey, userId: other.id, expiresAt: new Date(Date.now() + 60_000) } });
    await panel.enter("pmx_session=bia");
    const theirs = new TestPage(panel, "pmx_session=bia");
    await until("lista", () => theirs.messages.length > 0);
    assert.deepEqual(theirs.messages[0], { type: "machines", machines: [] });
    theirs.send({ type: "logs", targets: [{ machineId: machine.id, key: KEY }] });
    theirs.send({ type: "action", id: "1", machineId: machine.id, method: "start", keys: [KEY] });
    await until("resposta", () => theirs.result("1") !== undefined);
    assert.match(theirs.result("1")![0]!, /desconectada/);
    theirs.send({ type: "run", id: "2", machineId: machine.id, key: KEY, run: { type: "profile", kind: "memory" } });
    await until("recusa", () => theirs.result("2") !== undefined);
    assert.match(theirs.result("2")![0]!, /desconectada/);
    theirs.send({ type: "manage", id: "3", machineId: machine.id, key: KEY, manage: { type: "clear-logs" } });
    await until("recusa", () => theirs.result("3") !== undefined);
    assert.match(theirs.result("3")![0]!, /desconectada/);
    assert.deepEqual((await panel.request("GET", "/api/activity", { cookie: "pmx_session=bia" })).body, []);
    assert.deepEqual(theirs.logLines(), []);
    for (const [method, route] of [["DELETE", ""], ["POST", "/token"]] as const) {
      assert.equal((await panel.request(method, `/api/machines/${machine.id}${route}`, { cookie: "pmx_session=bia" })).status, 404);
    }
    assert.deepEqual((await panel.request("GET", `/api/machines/${machine.id}/history?key=${KEY}&range=1h`, { cookie: "pmx_session=bia" })).body.events, []);
    theirs.socket.terminate();
  });

  test("dados estranhos de uma máquina não quebram o painel", async () => {
    const { token, id } = await createMachine("Estranha");
    const socket = new WebSocket(`${panel.url.replace("http", "ws")}/agent`);
    await new Promise((r) => socket.once("open", r));
    socket.send(JSON.stringify({ type: "hello", protocol: LINK_PROTOCOL, token, hostname: 5, version: null }));
    const app = { key: "loja/api", status: "online", cpuPercent: 10, memoryBytes: 5e9, samples: [null, 3], error: "a\0b" };
    socket.send(JSON.stringify({ type: "state", now: "x", daemon: true, apps: [app, app, { key: "../x", status: "online" }, null], events: [{ app: "loja/api", type: "crashed", at: Date.now(), detail: "\0" }, { app: "loja/api", type: "crashed", at: 1e300 }] }));
    await until("situação limpa", () => page.machine(id)?.apps.length === 1);
    assert.equal(page.machine(id)!.apps[0]!.error, "ab");
    // Ao fechar, um PMX antigo manda uma lista vazia. Só a segunda seguida diz que os apps foram removidos.
    const empty = JSON.stringify({ type: "state", now: 0, daemon: true, apps: [] });
    const off = () => page.machine(id)!.apps.map((a) => [a.key, a.off]);
    socket.send(empty);
    await until("vazia", () => page.machine(id)?.apps.length === 0);
    socket.send(JSON.stringify({ type: "state", now: 0, daemon: false, apps: [] }));
    await until("PMX parado", () => page.machine(id)?.daemon === false);
    assert.deepEqual(off(), [["loja/api", true]]);
    socket.send(empty);
    socket.send(empty);
    await until("de volta", () => page.machine(id)?.daemon === true);
    socket.close();
    await until("saiu", () => page.machine(id)?.online === false);
    assert.deepEqual(off(), []);
  });

  test("o consumo é resumido por minuto e agrupado no histórico", async () => {
    const { id } = await createMachine("Medida");
    const recorder = new Recorder(panel.db, (e) => assert.fail(String(e)));
    const usage = (cpuPercent: number, memoryBytes: number) => readApps([{ key: "loja/api", status: "online", cpuPercent, memoryBytes }]);
    const minute = Math.floor(Date.now() / 60_000) * 60_000;
    recorder.addUsage(id, usage(10, 1e9), minute - 60_000);
    recorder.addUsage(id, usage(30, 5e9), minute - 59_000);
    recorder.addUsage(id, usage(50, 1e9), minute + 60_000); // Ainda não terminou.
    await recorder.flush();
    const read = async (range: string) => (await panel.request("GET", `/api/machines/${id}/history?key=loja/api&range=${range}`, { cookie })).body.points;
    assert.deepEqual(await read("1h"), [{ at: minute - 60_000, cpuAverage: 20, cpuMax: 30, memoryMax: 5e9 }]);
    assert.equal((await read("30d")).length, 1);
    await recorder.close();
    assert.equal(await panel.db.metric.count({ where: { app: { machineId: id } } }), 2, "ao encerrar, grava o que falta");
  });

  test("trocar o token desconecta a máquina, e remover apaga o que era dela", async () => {
    await panel.request("POST", `/api/machines/${machine.id}/token`, { cookie });
    await until("recusada", async () => /recusou o token/.test((await box.pmx("link")).out));
    const told = page.messages.length;
    assert.equal((await panel.request("DELETE", `/api/machines/${machine.id}`, { cookie })).status, 200);
    await until("página sem os problemas dela", () => page.messages.slice(told).some((m) => m.type === "issues"));
    assert.equal(await panel.db.event.count({ where: { app: { machineId: machine.id } } }), 0);
    assert.match((await box.pmx("unlink")).out, /Desconectada/);
    assert.match((await box.pmx("link")).out, /não está conectada/);
  });
});

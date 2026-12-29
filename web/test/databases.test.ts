import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { after, before, describe, test } from "node:test";
import type { DatabaseOverview, DatabaseRequest, LinkDatabase } from "../../src/shared/link.ts";
import { Sandbox, until } from "../../test/e2e/Sandbox.ts";
import { openDatabase, type Database } from "../server/database.ts";
import { Notifier } from "../server/live/Notifier.ts";
import { readDatabaseRequest, readDatabases } from "../server/live/readState.ts";
import { TERMINAL_LOCKED, type NewToken } from "../shared/api.ts";
import { skip, TEST_DATABASE_URL, TestPage, TestPanel } from "./TestPanel.ts";

const ID = "0123456789abcdef";
const FILE = "1700000000000-manual.dump";

test("bancos: só passam pedidos conhecidos", () => {
  assert.deepEqual(readDatabaseRequest({ type: "schedule", id: ID, schedule: { time: "03:00", keep: 7, x: 1 } }), { type: "schedule", id: ID, schedule: { time: "03:00", keep: 7 } });
  assert.deepEqual(readDatabaseRequest({ type: "restore", id: ID, file: FILE }), { type: "restore", id: ID, file: FILE, stopApps: true });
  for (const wrong of [
    null, { type: "overview" }, { type: "overview", id: "../x" }, { type: "sql", id: ID }, { type: "restore", id: ID, file: "../../config.json" }, { type: "delete-backup", id: ID, file: `../${FILE}` },
    { type: "schedule", id: ID, schedule: { time: "25:00", keep: 7 } }, { type: "schedule", id: ID, schedule: { time: "03:00", keep: 0 } }, { type: "schedule", id: ID, schedule: null }, { type: "end-connection", id: ID, pid: "1; DROP", since: 1 },
  ]) assert.equal(readDatabaseRequest(wrong), undefined, JSON.stringify(wrong));
  assert.deepEqual(readDatabases(undefined), [], "um PMX antigo não envia nada");
  assert.deepEqual(readDatabases([{ id: "x" }]), []);
  const [db] = readDatabases([{ id: ID, name: "loja", password: "segredo", backups: [{ file: "a/b", kind: "auto" }, { file: FILE, kind: "manual", at: 5, bytes: 1 }] }]);
  assert.deepEqual([db!.backups.length, "password" in db!], [1, false]);
});

test("bancos: avisa uma vez do backup automático que falhou de vez", async () => {
  const sent: string[] = [];
  const server = http.createServer((req, res) => { let body = ""; req.on("data", (d) => (body += d)).on("end", () => { sent.push(JSON.parse(body).text); res.end(); }); }).listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  const { port } = server.address() as { port: number };
  const notifier = new Notifier({ alerts: { findUnique: async () => ({ webhookUrl: `http://127.0.0.1:${port}/` }) } } as unknown as Database, (e) => assert.fail(String(e)));
  const machine = { id: "m", name: "Servidor", userId: "u" };
  const now = Date.now();
  const at = (last: Partial<NonNullable<LinkDatabase["last"]>>) => [{ id: ID, name: "loja", last: { kind: "backup", auto: true, at: now, ms: 1, ...last } } as LinkDatabase];
  notifier.databases(machine, [], at({}), now);
  notifier.databases(machine, [], at({ problem: "disco cheio", retrying: true }), now);
  notifier.databases(machine, [], at({ problem: "Interrompido.", auto: false }), now);
  notifier.databases(machine, undefined, at({ problem: "antigo", at: now - 3_600_000 }), now);
  const bad = at({ problem: "disco cheio" });
  notifier.databases(machine, [], bad, now);
  notifier.databases(machine, bad, bad, now);
  await until("aviso", () => sent.length > 0);
  await new Promise((resolve) => setTimeout(resolve, 100));
  server.close();
  assert.deepEqual(sent, ["[Servidor] O backup do banco loja não deu certo: disco cheio"]);
});

describe("bancos pelo painel", { skip }, () => {
  const panel = new TestPanel();
  const box = new Sandbox();
  const name = `pmx_test_${randomUUID().replaceAll("-", "")}`;
  const url = TEST_DATABASE_URL ? new URL(TEST_DATABASE_URL) : undefined;
  let [admin, db]: Database[] = [];
  let cookie = "";
  let machine: NewToken;
  let page: TestPage;
  let last = 0;
  const loja = () => page.machine(machine.id)!.databases.find((d) => d.name === name)!;
  const ask = async (request: object) => {
    const id = `d${++last}`;
    page.send({ type: "database", id, machineId: machine.id, request: { id: loja().id, ...request } as DatabaseRequest });
    await until("resposta", () => page.result(id) !== undefined, 60_000);
    return page.messages.find((m) => m.type === "result" && m.id === id) as { errors: string[]; output?: string };
  };

  before(async () => {
    admin = openDatabase(url!.href);
    await admin.$executeRawUnsafe(`CREATE DATABASE ${name}`);
    url!.pathname = name;
    db = openDatabase(url!.href);
    await db.$executeRawUnsafe("CREATE TABLE pedido AS SELECT generate_series(1, 100) AS id");
    await Promise.all([panel.open(), box.open()]);
    fs.writeFileSync(path.join(box.project, ".env"), `DATABASE_URL="${url!.href}"\n`);
    cookie = await panel.signUp();
    machine = (await panel.request("POST", "/api/machines", { cookie, body: { name: "Servidor" } })).body;
    const [, , address, token] = machine.command.split(" ");
    await box.upApiFresh();
    assert.equal((await box.pmx("link", address!, token!)).code, 0);
    page = new TestPage(panel, cookie);
    await until("banco", () => page.machine(machine.id)?.databases.some((d) => d.name === name) === true, 30_000);
  });
  after(async () => {
    page?.socket.terminate();
    await Promise.all([panel.close(), box.close(), db?.$disconnect()]);
    await admin?.$executeRawUnsafe(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
    await admin?.$disconnect();
  });

  test("exige a permissão do servidor e a senha confirmada", async () => {
    assert.match((await ask({ type: "backup" })).errors[0]!, /pmx link --terminal/);
    assert.equal((await box.pmx("link", "--terminal")).code, 0);
    await until("liberado", () => page.machine(machine.id)?.terminal?.enabled === true);
    for (const type of ["backup", "overview"]) assert.deepEqual((await ask({ type })).errors, [TERMINAL_LOCKED]);
    assert.equal((await panel.request("POST", "/api/terminal/unlock", { cookie, body: { password: "senha-de-teste" } })).status, 200);
  });

  test("faz e restaura um backup, com o app parado no meio, e registra quem fez", async () => {
    const overview = JSON.parse((await ask({ type: "overview" })).output!) as DatabaseOverview;
    assert.equal(overview.tables[0]!.name, "pedido");
    const finished = async (kind: string) => { await until(kind, () => loja().last?.kind === kind && !loja().job, 60_000); return loja().last!.problem; };
    assert.deepEqual((await ask({ type: "backup" })).errors, []);
    assert.equal(await finished("backup"), undefined);
    await db!.$executeRawUnsafe("DELETE FROM pedido");
    const { startedAt } = page.machine(machine.id)!.apps[0]!;
    assert.deepEqual((await ask({ type: "restore", file: loja().backups[0]!.file, stopApps: true })).errors, []);
    assert.equal(await finished("restore"), undefined);
    assert.equal(await db!.$executeRawUnsafe("DELETE FROM pedido"), 100);
    await until("app de volta", () => { const [app] = page.machine(machine.id)!.apps; return app!.status === "online" && app!.startedAt !== startedAt; });
    assert.deepEqual((await ask({ type: "schedule", schedule: { time: "03:00", keep: 5 } })).errors, []);
    await until("horário", () => loja().schedule?.keep === 5);
    assert.doesNotMatch(JSON.stringify(page.messages), /postgres(ql)?:\/\/|"password"/, "o endereço com a senha não sai do servidor");
    const rows = (await panel.request("GET", `/api/activity?machineId=${machine.id}`, { cookie })).body as Array<{ action: string; detail: string }>;
    assert.deepEqual(rows.map((r) => r.action).filter((a) => a.startsWith("database")), ["database-schedule", "database-restore", "database-backup"]);
    assert.equal(rows[0]!.detail, `${name}: todo dia às 03:00, guardando 5`);
  });
});

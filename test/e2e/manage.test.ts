import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { after, before, test } from "node:test";
import type { AppReporter } from "../../src/agent/AppReporter.ts";
import type { LinkManage, LogChunk, LogFileInfo, LogSearch } from "../../src/shared/link.ts";
import type { AppDetails, AppSettings } from "../../src/shared/protocol.ts";
import { Sandbox, until } from "./Sandbox.ts";

const box = new Sandbox();
const KEY = "loja-virtual/api";
const FILE = () => path.join(box.project, "pmx.json");
const BASE: AppSettings = { autorestart: true, metrics: true };
let reporter: AppReporter;
let describe: () => Promise<AppDetails>;

const manage = async (request: LinkManage): Promise<string[]> => (await reporter.manage(KEY, request).catch((e: Error) => ({ errors: [e.message] }))).errors;
const read = async <T>(request: LinkManage): Promise<T> => JSON.parse((await reporter.manage(KEY, request)).output!) as T;
const inFile = () => JSON.parse(fs.readFileSync(FILE(), "utf8"));

before(async () => {
  await box.open();
  process.env.PMX_HOME = box.home; // Lido ao importar.
  const client = new (await import("../../src/cli/DaemonClient.ts")).DaemonClient();
  reporter = new (await import("../../src/agent/AppReporter.ts")).AppReporter(client);
  describe = async () => (await client.requestIfRunning({ method: "describe", cwd: box.project, targets: [KEY] }))!.details![0]!;
  fs.writeFileSync(path.join(box.project, "app.js"), `
for (let i = 1; i <= 250; i++) console.log("Pedido " + i + " ação concluída");
console.error("\\x1b[31mErro: pedido 7 recusado\\x1b[0m");
require("child_process").spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { env: {} });
setInterval(() => {}, 1000);`);
  fs.writeFileSync(FILE(), JSON.stringify({ name: "loja-virtual", nota: "minha", apps: { API: { command: "node app.js", cwd: ".", maxMemory: null, env: { SENHA: "x" } } } }));
  assert.equal((await box.pmx("start")).code, 0);
  await reporter.state(); // É assim que o agente conhece os apps.
});
after(() => box.close());

test("muda as configurações no pmx.json sem tocar no resto", async () => {
  assert.deepEqual(await manage({ type: "settings", settings: { ...BASE, autorestart: false, maxMemory: "300M", port: box.port, health: "/saude", restartAt: "04:00" } }), []);
  assert.deepEqual(inFile(), { name: "loja-virtual", nota: "minha", apps: { API: { command: "node app.js", cwd: ".", maxMemory: "300M", env: { SENHA: "x" }, port: box.port, health: "/saude", autorestart: false, restartAt: "04:00" } } });
  assert.match((await box.pmx("describe", "api")).out, /\/saude[\s\S]*04:00/);
  assert.deepEqual(await manage({ type: "settings", settings: BASE }), []);
  assert.deepEqual(inFile().apps.API, { command: "node app.js", cwd: ".", maxMemory: null, env: { SENHA: "x" }, port: null, health: null, autorestart: true, restartAt: null });
});

test("recusa valores inválidos e tentativas de ir além das configurações", async () => {
  const before = fs.readFileSync(FILE(), "utf8");
  const invalid: Array<[Partial<AppSettings>, RegExp]> = [
    [{ maxMemory: "muito" }, /maxMemory/], [{ restartAt: "25:00" }, /restartAt/], [{ port: 99999 }, /port/],
    [{ health: "/x" }, /precisa de "port"/], [{ health: "http://intranet.exemplo/" }, /caminho do app/],
  ];
  for (const [settings, expected] of invalid) assert.match((await manage({ type: "settings", settings: { ...BASE, ...settings } }))[0]!, expected);
  assert.equal(fs.readFileSync(FILE(), "utf8"), before);
  assert.deepEqual(await manage({ type: "settings", settings: { ...BASE, command: "calc", cwd: "C:/" } as AppSettings }), []);
  assert.equal(inFile().apps.API.command, "node app.js");
  assert.equal(inFile().apps.API.cwd, ".");
});

test("busca e lê os arquivos de log inteiros, com as cópias antigas", async () => {
  const folder = path.join(box.home, "logs", "loja-virtual");
  fs.writeFileSync(path.join(folder, "api-out.log.1"), "linha antiga do pedido 7\n");
  fs.writeFileSync(path.join(folder, "api-out.log.segredo"), "pedido 7");
  const names = (await read<LogFileInfo[]>({ type: "log-files" })).map((f) => f.name).sort();
  assert.deepEqual(names, ["api-error.log", "api-out.log", "api-out.log.1"]);

  const search = (query: string, onlyErrors = false, skip = 0) => read<LogSearch>({ type: "search-logs", query, onlyErrors, skip });
  assert.deepEqual((await search("pedido 7 antiga")).matches.map((m) => m.text), ["linha antiga do pedido 7"]);
  const [error] = (await search("RECUSADO", true)).matches;
  assert.equal(error!.text, "Erro: pedido 7 recusado", "sem os códigos de cor");
  const first = await search("ação");
  assert.deepEqual([first.matches.length, first.more], [100, true]);
  const lines = [...first.matches, ...(await search("ação", false, 100)).matches, ...(await search("ação", false, 200)).matches];
  assert.equal(new Set(lines.map((m) => m.line)).size, 250);
  assert.equal(first.matches[0]!.before.length, 3);

  const chunk = await read<LogChunk>({ type: "read-log", name: "api-out.log", offset: 0 });
  assert.equal(chunk.text.trim().split("\n").length, 250);
  assert.equal(chunk.next, undefined);
  for (const name of ["api-out.log.segredo", "../../config.json"]) assert.match((await manage({ type: "read-log", name, offset: 0 }))[0]!, /não existe/);
});

test("encerra um processo do app, e só dele", async () => {
  await until("filho", async () => (await describe()).processes.length >= 3);
  const { processes } = await describe();
  const child = processes.find((p) => /^node/.test(p.name) && processes.some((o) => /^node/.test(o.name) && o.pid === p.parentPid))!;
  assert.match((await manage({ type: "kill-process", pid: process.pid }))[0]!, /não é mais deste app/);
  assert.deepEqual(await manage({ type: "kill-process", pid: child.pid }), []);
  await until("filho encerrado", async () => !(await describe()).processes.some((p) => p.pid === child.pid));
  assert.equal((await describe()).status, "online");
});

test("zera os reinícios e limpa os logs", async () => {
  await box.pmx("restart", "api");
  assert.equal((await describe()).restarts, 1);
  assert.deepEqual(await manage({ type: "reset" }), []);
  assert.equal((await describe()).restarts, 0);
  const limits = { megabytes: 20, copies: 3, days: 30 };
  assert.deepEqual(await read({ type: "log-limits" }), { megabytes: 10, copies: 5, days: 90, applied: true });
  assert.deepEqual(await manage({ type: "set-log-limits", limits }), []);
  assert.deepEqual(await read({ type: "log-limits" }), { ...limits, applied: true });
  assert.match((await manage({ type: "set-log-limits", limits: { ...limits, days: 0 } }))[0]!, /de 1 a 365 dias/);
  const folder = path.join(box.home, "logs", "loja-virtual");
  assert.deepEqual(await manage({ type: "delete-log", name: "api-out.log.1" }), []);
  assert.deepEqual(await manage({ type: "delete-log", name: "api-out.log" }), []);
  assert.ok(!fs.existsSync(path.join(folder, "api-out.log.1")) && fs.existsSync(path.join(folder, "api-out.log")), "o app ainda escreve no arquivo em uso");
  assert.match((await manage({ type: "delete-log", name: "../../config.json" }))[0]!, /não existe/);
  assert.deepEqual(await manage({ type: "clear-logs" }), []);
  assert.deepEqual(await read<LogFileInfo[]>({ type: "log-files" }), []);
});

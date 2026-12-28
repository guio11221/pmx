import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { after, before, test } from "node:test";
import type { DaemonClient } from "../../src/cli/DaemonClient.ts";
import type { AppDetails, DaemonReply, InsideRequest } from "../../src/shared/protocol.ts";
import { Sandbox, until } from "./Sandbox.ts";

const box = new Sandbox();
let client: DaemonClient;
const APP = `
let fila = 3;
pmx.metric("fila", () => fila, "itens");
pmx.metric("quebrada", () => { throw new Error("não"); });
pmx.action("esvaziar", async () => { const antes = fila; fila = 0; return { antes }; });
pmx.action("falhar", () => { throw new Error("sem permissão"); });
require("http").createServer((q, r) => { r.statusCode = q.url === "/erro" ? 500 : 200; setTimeout(() => r.end("ok"), 30); }).listen(process.env.PORT);`;

const details = async (key: string): Promise<AppDetails | undefined> =>
  (await client.requestIfRunning({ method: "describe", cwd: box.project, targets: [`loja-virtual/${key}`] }))?.details?.[0];
const run = async (key: string, request: InsideRequest): Promise<DaemonReply> => (await client.requestIfRunning({ method: "run", key: `loja-virtual/${key}`, run: request }))!;

before(async () => {
  await box.open();
  process.env.PMX_HOME = box.home; // Lido ao importar.
  client = new (await import("../../src/cli/DaemonClient.ts")).DaemonClient();
  const files = {
    "app.js": APP,
    "breve.js": `console.log("módulo:", typeof pmx, process.env.NODE_OPTIONS);`,
    "package.json": `{"scripts":{"dev":"node app.js"}}`,
    "pmx.json": JSON.stringify({ name: "loja-virtual", apps: {
      api: { command: "npm run dev", port: box.port, env: { NODE_OPTIONS: "--no-warnings" } },
      breve: { command: "node breve.js" },
      sem: { command: "node breve.js", metrics: false },
    } }),
  };
  for (const [name, content] of Object.entries(files)) fs.writeFileSync(path.join(box.project, name), content);
});
after(() => box.close());

test("mede o app por dentro, com as métricas dele e o HTTP", async () => {
  const start = await box.pmx("start");
  assert.equal(start.code, 0, start.out);
  await until("módulo conectado", async () => (await details("api"))?.inside !== undefined);
  for (const url of ["/", "/", "/", "/erro"]) await (await fetch(`http://localhost:${box.port}${url}`)).text();
  await until("pedidos contados", async () => (await details("api"))?.inside?.http?.perMinute === 4);
  const { inside } = (await details("api"))!;
  assert.equal(inside!.http!.failuresPerMinute, 1);
  assert.ok(inside!.http!.p95Ms! >= 25 && inside!.http!.p95Ms! < 1000, `p95 ${inside!.http!.p95Ms}`);
  assert.deepEqual(inside!.metrics, [{ name: "fila", value: 3, unit: "itens" }]);
  assert.deepEqual(inside!.actions, ["esvaziar", "falhar"]);
  assert.ok(inside!.heapUsedBytes > 1e6 && inside!.heapUsedBytes <= inside!.heapTotalBytes);
  assert.ok(inside!.samples.length > 0);
  assert.match((await box.pmx("describe", "api")).out, /http\s+4 por minuto[\s\S]*fila: 3 itens[\s\S]*esvaziar, falhar/);
});

test("executa as ações do app e devolve a resposta ou o erro", async () => {
  assert.deepEqual(JSON.parse((await run("api", { type: "action", name: "esvaziar" })).output!), { antes: 3 });
  assert.deepEqual((await run("api", { type: "action", name: "falhar" })).errors, ["sem permissão"]);
  assert.match((await run("api", { type: "action", name: "outra" })).errors[0]!, /não tem esta ação/);
  assert.match((await run("sem", { type: "action", name: "x" })).errors[0]!, /não está rodando/);
});

test("coleta perfis de CPU e memória, um de cada vez", async () => {
  const cpu = run("api", { type: "profile", kind: "cpu" });
  await new Promise((r) => setTimeout(r, 500));
  assert.match((await run("api", { type: "profile", kind: "memory" })).errors[0]!, /em andamento/);
  assert.ok(JSON.parse((await cpu).output!).samples.length > 0);
  const memory = await run("api", { type: "profile", kind: "memory" });
  assert.ok(JSON.parse(memory.output!).head);
});

test("não segura um app que termina, e metrics: false o deixa de fora", async () => {
  await until("terminaram", async () => (await details("breve"))?.status === "finished" && (await details("sem"))?.status === "finished");
  assert.match(box.appLog("breve"), /módulo: object .*pmx\.cjs/);
  assert.match(box.appLog("sem"), /módulo: undefined/);
});

test("volta a medir quando o daemon é reaberto", async () => {
  box.killDaemon();
  await box.pmx("list");
  await until("reconectou", async () => (await details("api"))?.inside?.metrics[0]?.value === 0);
  await box.pmx("stop", "api");
  await until("saiu", async () => (await details("api"))?.inside === undefined);
});

import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { isAlive, Sandbox, until } from "./Sandbox.ts";

const box = new Sandbox();
before(async () => {
  await box.open();
  await box.addApi();
});
after(() => box.close());

test("retoma os apps se o daemon cair, sem perder logs nem deixar órfãos", async () => {
  const pids = await box.upApi();
  box.killDaemon();
  await sleep(1000);
  assert.ok(pids.every(isAlive), "os apps caíram junto com o daemon");
  const size = box.appLog("api").length;
  await sleep(1000);
  assert.ok(box.appLog("api").length > size, "os logs pararam");

  assert.match((await box.pmx("list")).out, /api\s+│ rodando/);
  assert.deepEqual(box.appPids(), pids, "o app foi reiniciado em vez de retomado");
  assert.equal((await box.pmx("stop", "api")).code, 0);
  assert.ok(!pids.some(isAlive), "sobrou processo órfão");
});

test("reinicia um app retomado que caiu", async () => {
  const pids = await box.upApi();
  box.killDaemon();
  await sleep(500);
  await box.pmx("list");
  // Encerrar o servidor pode já derrubar o filho dele.
  for (const pid of pids) if (isAlive(pid)) process.kill(pid);
  await until("novo processo", () => box.readPid("server.pid") !== pids[0], 30_000);
  assert.equal((await box.pmx("stop")).code, 0);
});

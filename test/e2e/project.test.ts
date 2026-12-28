import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { after, before, test } from "node:test";
import { isAlive, Sandbox } from "./Sandbox.ts";

const box = new Sandbox();
before(async () => {
  await box.open();
  await box.addApi();
});
after(() => box.close());

test("chamadas simultâneas abrem um só daemon", async () => {
  assert.equal((await box.pmx("kill")).code, 0);
  const starts = () => box.daemonLog().match(/daemon iniciado/g)!.length;
  const previous = starts();
  const results = await Promise.all([1, 2, 3, 4].map(() => box.pmx("list")));
  assert.ok(results.every((r) => r.code === 0), JSON.stringify(results));
  assert.equal(starts(), previous + 1);
});

test("usa o pmx.json da pasta", async () => {
  assert.equal((await box.pmx("delete", "loja-virtual")).code, 0);
  fs.writeFileSync(
    path.join(box.project, "pmx.json"),
    JSON.stringify({ name: "loja", apps: { web: { command: "node neto.js" } } }),
  );
  const up = await box.pmx("start");
  assert.equal(up.code, 0, up.out);
  assert.match(up.out, /loja\s+│ web\s+│ rodando/);
  assert.equal((await box.pmx("delete", "loja")).code, 0);
  assert.ok(!isAlive(box.readPid("neto.pid")));
});

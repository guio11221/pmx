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

  // Como em produção: um segundo app do mesmo projeto, removido pelo id, não pode derrubar o primeiro.
  const file = path.join(box.project, "pmx.json");
  const web = { command: "node neto.js" };
  fs.writeFileSync(file, JSON.stringify({ name: "loja", nota: "minha", apps: { web, Loja: { command: "node -e 0" } } }));
  const row = (await box.pmx("list")).out.split("\n").find((line) => /│ loja\s+│ loja /.test(line))!;
  const pid = box.readPid("neto.pid");
  const removed = await box.pmx("delete", row.match(/\d+/)![0]);
  assert.equal(removed.code, 0, removed.out);
  assert.ok(removed.out.includes("loja/loja") && removed.out.includes(file), removed.out);
  assert.deepEqual(JSON.parse(fs.readFileSync(file, "utf8")), { name: "loja", nota: "minha", apps: { web } });
  assert.ok(isAlive(pid) && box.readPid("neto.pid") === pid, "o outro app não parou nem reiniciou");
  assert.match((await box.pmx("list")).out, /loja\s+│ web\s+│ rodando/);

  // O último app leva o cadastro junto, e o arquivo fica.
  assert.equal((await box.pmx("delete", "loja/web")).code, 0);
  assert.ok(!isAlive(pid));
  assert.doesNotMatch((await box.pmx("list")).out, /loja/);
  assert.deepEqual(Object.keys(JSON.parse(fs.readFileSync(file, "utf8")).apps), ["web"]);

  assert.equal((await box.pmx("start", "loja/web")).code, 0, "volta pela pasta, com o nome do app");
  assert.match((await box.pmx("delete", "loja")).out, /projeto loja \(web\)/);
  assert.ok(!isAlive(box.readPid("neto.pid")));
});

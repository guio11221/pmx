import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { Sandbox } from "./Sandbox.ts";

const box = new Sandbox();
before(async () => {
  await box.open();
  for (const app of ["a", "b", "c"]) await box.pmx("start", "node neto.js", "--name", app);
  await box.pmx("stop", "all");
});
after(() => box.close());

test("comandos aceitam ids, vários de uma vez, e all", async () => {
  const up = await box.pmx("start", "0", "2");
  assert.equal(up.code, 0, up.out);
  assert.match(up.out, /0 │ loja-virtual │ a\s+│ rodando/);
  assert.match(up.out, /2 │ loja-virtual │ c\s+│ rodando/);
  assert.doesNotMatch(up.out, /│ b /);
  assert.match((await box.pmx("logs", "0", "2", "--nostream")).out, /0\|loja-virtual\/a \| tique/);

  assert.equal((await box.pmx("stop", "0")).code, 0);
  const ps = (await box.pmx("list")).out;
  assert.match(ps, /│ a\s+│ parado/);
  assert.match(ps, /│ c\s+│ rodando/);
  assert.equal((await box.pmx("stop", "all")).code, 0);
  assert.doesNotMatch((await box.pmx("list")).out, /rodando/);
});

test("o id de um app removido não volta para outro", async () => {
  assert.equal((await box.pmx("delete", "1")).code, 0);
  assert.match((await box.pmx("start", "node", "neto.js", "--name", "d")).out, /id 3/);
  assert.equal((await box.pmx("kill")).code, 0);
  assert.match((await box.pmx("list", "3")).out, /3 │ loja-virtual │ d/);
  assert.notEqual((await box.pmx("start", "1")).code, 0);
  assert.equal((await box.pmx("delete", "all")).code, 0);
  assert.match((await box.pmx("list")).out, /Nenhum app cadastrado/);
});

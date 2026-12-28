import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { Sandbox, until } from "./Sandbox.ts";

const box = new Sandbox();
before(async () => {
  await box.open();
});
after(() => box.close());

test("reinicia quando cai e desiste no limite", async () => {
  assert.equal((await box.pmx("start", "cai.js")).code, 1);
  await until("desistir", async () => /cai\s+│ erro/.test((await box.pmx("list")).out), 60_000);
  assert.equal(box.appLog("cai", "error").match(/quebrei/g)!.length, 6);
  assert.match((await box.pmx("list", "cai")).out, /saiu com código 3/);
});

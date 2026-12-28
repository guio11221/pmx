import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { Sandbox, until } from "./Sandbox.ts";

const box = new Sandbox();
before(async () => {
  await box.open();
});
after(() => box.close());

test("o start avisa se o app cai na hora", async () => {
  const { code, out } = await box.pmx("start", "exit 3", "--name", "na-hora");
  assert.equal(code, 1);
  assert.match(out, /saiu com código 3/);
  await box.pmx("stop", "na-hora");
});

test("reinicia quando cai e desiste no limite", async () => {
  await box.pmx("start", "cai.js"); // Pode responder antes de o Node abrir e cair.
  await until("desistir", async () => /cai\s+│ erro/.test((await box.pmx("list")).out), 60_000);
  assert.equal(box.appLog("cai", "error").match(/quebrei/g)!.length, 6);
  assert.match((await box.pmx("list", "cai")).out, /saiu com código 3/);
});

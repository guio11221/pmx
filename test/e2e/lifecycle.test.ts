import assert from "node:assert/strict";
import net from "node:net";
import { after, before, test } from "node:test";
import { isAlive, Sandbox, until } from "./Sandbox.ts";

const box = new Sandbox();
before(async () => {
  await box.open();
  await box.addApi();
});
after(() => box.close());

test("inicia por npm, mostra a porta e para a árvore inteira", async () => {
  const pids = await box.upApi();
  await until("porta no ps", async () => (await box.pmx("list")).out.includes(String(box.port)));
  assert.equal(await (await fetch(`http://127.0.0.1:${box.port}`)).text(), "ok");
  assert.match((await box.pmx("logs", "api", "--nostream", "--lines", "500")).out, /no ar: ação/);

  assert.ok(pids.every(isAlive));
  assert.equal((await box.pmx("stop")).code, 0);
  assert.ok(!pids.some(isAlive), "sobrou processo órfão");
  assert.match((await box.pmx("list")).out, /parado/);
});

test("recusa iniciar com a porta ocupada e diz por quem", async () => {
  const blocker = net.createServer().listen(box.port);
  await new Promise((r) => blocker.once("listening", r));
  const up = await box.pmx("start", "api");
  await new Promise((r) => blocker.close(r));
  assert.equal(up.code, 1);
  assert.match(up.out, new RegExp(`porta ${box.port} já está em uso.*PID ${process.pid}`));
});

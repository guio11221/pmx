import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { after, before, test } from "node:test";
import { Sandbox } from "./Sandbox.ts";

const box = new Sandbox();
const file = path.join(box.project, "pmx.json");
const readFile = () => JSON.parse(fs.readFileSync(file, "utf8"));
before(() => box.open());
after(() => box.close());

test("sem configuração, o start indica o init", async () => {
  const start = await box.pmx("start");
  assert.equal(start.code, 1);
  assert.match(start.out, /pmx init/);
});

test("init e start: do zero ao app rodando, sem editar nada", async () => {
  fs.writeFileSync(path.join(box.project, ".env"), `PORT=${box.port}\nSENHA=segredo\n`);
  const init = await box.pmx("init");
  assert.equal(init.code, 0, init.out);
  assert.match(init.out, /npm run dev, porta \d+ {2}\(script "dev" do package\.json\)/);
  assert.equal(readFile().apps["loja-virtual"].port, box.port);
  assert.doesNotMatch(fs.readFileSync(file, "utf8"), /segredo/);

  const start = await box.pmx("start");
  assert.equal(start.code, 0, start.out);
  assert.match(start.out, /Usando .*pmx\.json/);
  assert.match(start.out, /loja-virtual │ loja-virtual │ rodando/);
});

test("não sobrescreve sem --force, e uma edição vale no restart", async () => {
  const again = await box.pmx("init");
  assert.equal(again.code, 1);
  assert.match(again.out, /Já existe/);

  const config = readFile();
  config.apps["loja-virtual"].env = { AVISO: "editado" };
  config.apps["loja-virtual"].command = `node -e "console.log(process.env.AVISO); setInterval(() => {}, 1000)"`;
  fs.writeFileSync(file, JSON.stringify(config));
  assert.equal((await box.pmx("restart")).code, 0);
  assert.match(box.appLog("loja-virtual"), /editado/);
  assert.equal((await box.pmx("delete", "loja-virtual")).code, 0);
});

test("leva para o arquivo o que já estava cadastrado, mantendo o id", async () => {
  fs.rmSync(file);
  await box.pmx("start", "neto.js", "--name", "tique", "--max-memory-restart", "1G");
  await box.pmx("start", "npm run dev", "--name", "api", "--no-autorestart");
  await box.pmx("stop", "api");
  const before = (await box.pmx("list")).out;
  const init = await box.pmx("init");
  assert.equal(init.code, 0, init.out);
  assert.deepEqual([readFile().apps.tique.command, readFile().apps.tique.maxMemory], ["node neto.js", "1G"]);
  // Só completa a porta, que está no .env, em quem roda o comando detectado.
  const { tique, api } = readFile().apps;
  assert.deepEqual([tique.port, api.port, api.autorestart], [null, box.port, false]);
  const id = /(\d+) │ loja-virtual │ tique/;
  const start = await box.pmx("start");
  assert.match(start.out, /tique │ rodando/);
  assert.equal(start.out.match(id)![1], before.match(id)![1]);
});

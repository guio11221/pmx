import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { after, before, test } from "node:test";
import { Sandbox, until } from "./Sandbox.ts";

const box = new Sandbox();
before(async () => {
  await box.open();
  // Responde até existir o arquivo "travar"; o processo continua vivo.
  fs.writeFileSync(
    path.join(box.project, "saude.js"),
    `const fs = require("fs");
     require("http").createServer((q, r) => { r.statusCode = fs.existsSync("travar") ? 503 : 200; r.end(); }).listen(process.env.PORT);`,
  );
  fs.writeFileSync(path.join(box.project, "guloso.js"), `const b = Buffer.alloc(150e6, 1); setInterval(() => b[0], 1000);`);
});
after(() => box.close());

test("percebe quando o app trava e quando volta, sem reiniciá-lo", async () => {
  const start = await box.pmx("start", "saude.js", "--port", String(box.port), "--health", "/ok");
  assert.equal(start.code, 0, start.out);
  await until("saúde ok", async () => /rodando │ ok/.test((await box.pmx("list")).out));
  const flag = path.join(box.project, "travar");
  fs.writeFileSync(flag, "");
  await until("sem resposta", async () => /sem resposta/.test((await box.pmx("list")).out), 40_000);
  fs.rmSync(flag);
  await until("volta", async () => /rodando │ ok/.test((await box.pmx("list")).out));

  const { out } = await box.pmx("describe", "saude");
  assert.match(out, /comando\s+node saude\.js/);
  assert.match(out, /reinícios\s+0/);
  assert.match(out, /node(\.exe)? \(PID \d+/);
  assert.match(out, /iniciou[\s\S]*respondeu[\s\S]*travou[\s\S]*respondeu/);
});

test("reinicia quem passa do limite de memória", async () => {
  await box.pmx("start", "guloso.js", "--max-memory-restart", "100M");
  await until("queda por memória", async () => /caiu.*acima do limite de 100M/.test((await box.pmx("history", "guloso")).out));
  await until("reinício", async () => ((await box.pmx("history", "guloso")).out.match(/iniciou/g)?.length ?? 0) >= 2);
  assert.equal((await box.pmx("stop", "guloso")).code, 0);
  assert.match((await box.pmx("history", "guloso")).out, /parou/);
});

test("flush esvazia os logs, e monit fora de um terminal explica o motivo", async () => {
  assert.equal((await box.pmx("flush", "guloso")).code, 0);
  assert.equal(box.appLog("guloso"), "");
  const monit = await box.pmx("monit");
  assert.equal(monit.code, 1);
  assert.match(monit.out, /terminal interativo/);
});

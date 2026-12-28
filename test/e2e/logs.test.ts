import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { after, before, test } from "node:test";
import { CLI, Sandbox, until } from "./Sandbox.ts";

const box = new Sandbox();
before(async () => {
  await box.open();
  // Escreve nos dois quando o arquivo "falar" aparece.
  fs.writeFileSync(
    path.join(box.project, "fala.js"),
    `const fs = require("fs");
     console.log("normal antiga"); console.error("erro antigo");
     setInterval(() => {
       if (!fs.existsSync("falar")) return;
       fs.rmSync("falar");
       console.log("normal nova");
       setTimeout(() => console.error("erro novo"), 400);
       setTimeout(() => console.log("normal final"), 800);
     }, 100);`,
  );
  const start = await box.pmx("start", "fala.js", "--name", "fala");
  assert.equal(start.code, 0, start.out);
});
after(() => box.close());

test("grava saída e erros em arquivos separados, só com o que o app escreveu", () => {
  assert.equal(box.appLog("fala", "out"), "normal antiga\n");
  assert.equal(box.appLog("fala", "error"), "erro antigo\n");
});

test("mostra os dois juntos, ou só um deles", async () => {
  const logs = (...args: string[]) => box.pmx("logs", "fala", "--nostream", ...args).then((r) => r.out);
  const both = await logs();
  assert.match(both, /fala-out\.log, últimas 1 linhas:\r?\n0\|loja-virtual\/fala \| normal antiga/);
  assert.match(both, /fala-error\.log, últimas 1 linhas:\r?\n0\|loja-virtual\/fala \| erro antigo/);
  assert.match(both, /PMX +\| .*iniciou/);
  assert.doesNotMatch(await logs("--err"), /normal antiga|iniciou/);
  assert.doesNotMatch(await logs("--out"), /erro antigo|iniciou/);
  assert.deepEqual((await logs("--raw")).trim().split("\n").sort(), ["erro antigo", "normal antiga"]);
});

test("ao vivo, intercala saída, erros e avisos do PMX na ordem em que chegam", async (t) => {
  const env = { ...process.env, PMX_HOME: box.home, NO_COLOR: "1" };
  const child = spawn(process.execPath, [CLI, "logs", "fala", "--lines", "0", "--timestamp"], { cwd: box.project, env });
  t.after(() => child.kill());
  let out = "";
  child.stdout.setEncoding("utf8").on("data", (chunk: string) => (out += chunk));

  const inOrder = /\d\d:\d\d:\d\d 0\|loja-virtual\/fala \| normal nova\n.*erro novo\n.*normal final\n/;
  // Repete porque o "logs" pode começar a acompanhar no meio de uma sequência.
  await until("sequência completa e em ordem", async () => {
    if (inOrder.test(out)) return true;
    fs.writeFileSync(path.join(box.project, "falar"), "");
    await new Promise((r) => setTimeout(r, 1500));
    return false;
  });
  assert.doesNotMatch(out, /antig/);
  await box.pmx("stop", "fala");
  await until("aviso do PMX", () => /PMX +\| .*parou/.test(out));
});

test("flush esvazia os dois", async () => {
  await box.pmx("flush", "fala");
  assert.equal(box.appLog("fala", "out") + box.appLog("fala", "error"), "");
});

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { after, before, describe, test } from "node:test";
import { isAlive, Sandbox, until } from "./Sandbox.ts";

/** O que só existe no Linux: sinais, sockets em arquivo e órfãos adotados pelo init. */
describe("no Linux", { skip: process.platform !== "linux" }, () => {
  const box = new Sandbox();
  const file = (name: string) => path.join(box.project, name);
  before(() => box.open());
  after(() => box.close());

  test("ao parar, o app recebe SIGTERM uma vez e tem tempo de terminar", async () => {
    fs.writeFileSync(file("educado.js"), `process.on("SIGTERM", () => { console.log("fechando"); setTimeout(() => { console.log("fechado"); process.exit(0); }, 1000); });
setInterval(() => {}, 1000); console.log("pronto");`);
    assert.equal((await box.pmx("start", "node educado.js", "--name", "educado")).code, 0);
    await until("pronto", () => box.appLog("educado").includes("pronto"));
    assert.equal((await box.pmx("stop", "educado")).code, 0);
    assert.deepEqual(box.appLog("educado").trim().split("\n"), ["pronto", "fechando", "fechado"]);
  });

  test("um app que ignora o SIGTERM é forçado a parar", async () => {
    fs.writeFileSync(file("teimoso.js"), `process.on("SIGTERM", () => {}); setInterval(() => {}, 1000); require("fs").writeFileSync("teimoso.pid", String(process.pid)); console.log("pronto");`);
    assert.equal((await box.pmx("start", "node teimoso.js", "--name", "teimoso")).code, 0);
    await until("pronto", () => box.appLog("teimoso").includes("pronto"));
    const stopped = await box.pmx("stop", "teimoso");
    assert.equal(stopped.code, 0, stopped.out);
    assert.equal(isAlive(box.readPid("teimoso.pid")), false);
  });

  test("um processo que perdeu o pai para junto com o app", async () => {
    // O shell do meio termina na hora, e o init adota o que ele deixou.
    fs.writeFileSync(file("orfao.sh"), `(sh -c 'node -e "setInterval(() => {}, 1000)" & echo $! > orfao.pid')\nexec sleep 1000`);
    assert.equal((await box.pmx("start", "sh orfao.sh", "--name", "orfao")).code, 0);
    await until("órfão", () => fs.existsSync(file("orfao.pid")) && fs.readFileSync(file("orfao.pid"), "utf8").trim() !== "");
    const pid = box.readPid("orfao.pid");
    assert.ok(isAlive(pid));
    assert.match((await box.pmx("describe", "orfao")).out, new RegExp(`PID ${pid}`));
    assert.equal((await box.pmx("stop", "orfao")).code, 0);
    assert.equal(isAlive(pid), false);
  });

  test("depois de um kill -9, o próximo comando abre um daemon só e retoma o app", async () => {
    const pids = await box.upApiFresh();
    process.kill(Number(box.daemonLog().match(/PID (\d+)/g)!.at(-1)!.slice(4)), "SIGKILL");
    const all = await Promise.all([1, 2, 3, 4].map(() => box.pmx("list")));
    for (const { code, out } of all) assert.equal(code, 0, out);
    await until("retomado", async () => /api\s+│ rodando/.test((await box.pmx("list")).out));
    assert.ok(pids.every(isAlive));
    const daemons = [...box.daemonLog().matchAll(/iniciado, PID (\d+)/g)].map((m) => Number(m[1])).filter(isAlive);
    assert.equal(daemons.length, 1);
  });

  test("outros usuários não alcançam os canais nem leem os arquivos do PMX", () => {
    const mode = (name: string) => (fs.statSync(path.join(box.home, name)).mode & 0o777).toString(8);
    assert.deepEqual([mode("."), mode("run"), mode("state.json"), mode("config.json")], ["700", "700", "600", "600"]);
  });
});

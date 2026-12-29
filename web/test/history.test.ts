import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { WebSocket } from "ws";
import { LINK_PROTOCOL } from "../../src/shared/link.ts";
import { until } from "../../test/e2e/Sandbox.ts";
import { Recorder } from "../server/live/Recorder.ts";
import { readApps, readSystem } from "../server/live/readState.ts";
import { UptimeStore } from "../server/live/UptimeStore.ts";
import type { LimitRule, MachineHistory, NewToken } from "../shared/api.ts";
import { deviceKey, skip, TestPage, TestPanel } from "./TestPanel.ts";

const HOUR = 60 * 60_000;

describe("histórico, disponibilidade e limites", { skip }, () => {
  const panel = new TestPanel();
  let cookie = "";
  let machine: NewToken;
  const theirs = { cookie: "pmx_session=bia" };
  before(async () => {
    await panel.open();
    cookie = await panel.signUp();
    machine = (await panel.request("POST", "/api/machines", { cookie, body: { name: "Servidor" } })).body;
    const { hashSecret } = await import("../server/auth/secrets.ts");
    const other = await panel.db.user.create({ data: { name: "Bia", email: "bia@teste.dev", passwordHash: "x" } });
    await panel.db.session.create({ data: { tokenHash: hashSecret("bia"), deviceKey, userId: other.id, expiresAt: new Date(Date.now() + 60_000) } });
  });
  after(() => panel.close());
  const fail = (e: unknown) => assert.fail(String(e));

  test("o consumo do computador é gravado por minuto, com o disco mais cheio", async () => {
    const recorder = new Recorder(panel.db, fail);
    const minute = Math.floor(Date.now() / 60_000) * 60_000 - 60_000;
    const disks = [{ name: "C:\\", usedBytes: 50, totalBytes: 200 }, { name: "D:\\", usedBytes: 90, totalBytes: 100 }, { name: "E:\\", usedBytes: 0, totalBytes: 0 }];
    const read = (cpuPercent: number, more = {}) => readSystem({ cpuPercent, memoryBytes: 4e9, totalMemoryBytes: 8e9, ...more })!;
    recorder.addSystem(machine.id, read(10, { disks }), minute);
    recorder.addSystem(machine.id, read(30), minute + 1000);
    await recorder.flush();
    await recorder.close();
    const usage = (as: { cookie: string }, range = "1h") => panel.request("GET", `/api/machines/${machine.id}/usage?range=${range}`, as);
    assert.deepEqual(((await usage({ cookie })).body as MachineHistory).points, [{ at: minute, cpuAverage: 20, cpuMax: 30, memoryMax: 4e9, memoryTotal: 8e9, diskMax: 90 }]);
    assert.deepEqual((await usage(theirs)).body.points, []);
    assert.equal((await usage({ cookie }, "2h")).status, 400);
  });

  test("a disponibilidade conta o tempo em cada situação, e ignora o que foi parado e o que não foi visto", async () => {
    const recorder = new Recorder(panel.db, fail);
    const store = new UptimeStore(panel.db, recorder, fail);
    const hour = Math.floor(Date.now() / HOUR) * HOUR - HOUR;
    const say = (seconds: number, status: string, health?: string) => store.add(machine.id, readApps([{ key: "loja/api", status, health }]), hour + seconds * 1000);
    say(0, "online");
    say(10, "restarting");
    say(12, "online", "unhealthy");
    say(15, "online", "healthy");
    say(20, "stopped");
    say(30, "online");
    await store.flush();
    say(100, "online"); // Mais de 30 segundos sem notícia.
    store.disconnected(machine.id);
    say(105, "online");
    say(110, "errored");
    await store.close();
    await recorder.close();
    const read = async (as: { cookie: string }) => (await panel.request("GET", "/api/uptime?days=1", as)).body;
    assert.deepEqual(await read({ cookie }), [{ machineId: machine.id, key: "loja/api", hours: [{ at: hour, up: 20, down: 5 }] }]);
    assert.deepEqual(await read(theirs), []);
  });

  test("as quedas vêm dos eventos gravados", async () => {
    const recorder = new Recorder(panel.db, fail);
    const at = Date.now() - 60_000;
    await recorder.addEvents(machine.id, [{ app: "loja/api", type: "crashed", at, detail: "código 1" }, { app: "loja/api", type: "started", at: at + 2000 }]);
    await recorder.close();
    const read = async (as: { cookie: string }) => (await panel.request("GET", `/api/outages?machineId=${machine.id}&key=loja/api`, as)).body;
    assert.deepEqual(await read({ cookie }), [{ from: at, to: at + 2000, type: "crashed", detail: "código 1" }]);
    assert.deepEqual(await read(theirs), []);
  });

  test("os limites são conferidos, salvos e valem só para quem os criou", async () => {
    const save = (body: object[], as = { cookie }) => panel.request("PUT", "/api/limits", { ...as, body });
    const general: LimitRule = { metric: "cpu", max: 80, minutes: 5 };
    const own: LimitRule = { ...general, max: 95, machineId: machine.id, key: "loja/api" };
    assert.deepEqual((await save([own, general])).body, [general, own]);
    assert.deepEqual((await panel.request("GET", "/api/limits", { cookie })).body, [general, own]);
    assert.deepEqual((await panel.request("GET", "/api/limits", theirs)).body, []);
    for (const wrong of [[general, general], [{ ...general, max: 101 }], [{ ...general, minutes: 0 }], [{ ...general, key: "loja/api" }], [{ ...general, metric: "x" }]]) {
      assert.equal((await save(wrong)).status, 400);
    }
    assert.equal((await save([own], theirs)).status, 404, "a máquina é de outra pessoa");
    assert.equal((await panel.request("GET", "/api/limits", { cookie })).body.length, 2, "uma recusa não apaga os que havia");
  });

  test("uma máquina conectada mostra os discos, e removê-la leva os limites dela", async () => {
    const page = new TestPage(panel, cookie);
    const socket = new WebSocket(`${panel.url.replace("http", "ws")}/agent`);
    await new Promise((r) => socket.once("open", r));
    socket.send(JSON.stringify({ type: "hello", protocol: LINK_PROTOCOL, token: machine.token, hostname: "x", version: "1" }));
    const system = { cpuPercent: 1, memoryBytes: 1, totalMemoryBytes: 2, disks: [{ name: "C:\\", usedBytes: 1, totalBytes: 2 }, null] };
    socket.send(JSON.stringify({ type: "state", now: Date.now(), daemon: true, apps: [], events: [], system }));
    await until("discos", () => page.machine(machine.id)?.system?.disks?.length === 1);
    assert.deepEqual(page.machine(machine.id)!.overLimits, []);
    socket.close();
    // Remover antes disso deixaria para trás a espera do aviso de servidor desconectado.
    await until("saiu", () => page.machine(machine.id)?.online === false);
    await panel.request("DELETE", `/api/machines/${machine.id}`, { cookie });
    assert.deepEqual((await panel.request("GET", "/api/limits", { cookie })).body, [{ metric: "cpu", max: 80, minutes: 5 }]);
    page.socket.terminate();
  });
});

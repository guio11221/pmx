import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, describe, test } from "node:test";
import { CLI, Sandbox, until } from "../../test/e2e/Sandbox.ts";
import { TERMINAL_LOCKED, type NewToken } from "../shared/api.ts";
import { skip, TestPage, TestPanel } from "./TestPanel.ts";

const isWindows = process.platform === "win32";
/** Um comando cuja resposta não aparece no que foi digitado. */
const sum = (word: string) => `echo "${word}-${isWindows ? "$(40+2)" : "$((40+2))"}"\r`;

describe("terminal pelo painel", { skip }, () => {
  const panel = new TestPanel();
  const box = new Sandbox();
  const terminal = randomUUID();
  let cookie = "";
  let machine: NewToken;
  let page: TestPage;
  let last = 0;
  before(async () => {
    await Promise.all([panel.open(), box.open()]);
    cookie = await panel.signUp();
    machine = (await panel.request("POST", "/api/machines", { cookie, body: { name: "Servidor" } })).body;
    const [, , url, token] = machine.command.split(" ");
    assert.equal((await box.pmx("link", url!, token!)).code, 0);
    page = new TestPage(panel, cookie);
    await until("terminal informado", () => page.machine(machine.id)?.terminal !== undefined);
  });
  after(async () => {
    page?.socket.terminate();
    await Promise.all([panel.close(), box.close()]);
  });

  const ask = async (from: TestPage, type: "terminal-open" | "terminal-attach", id: string = terminal): Promise<string[]> => {
    const request = String(++last);
    from.send(type === "terminal-open" ? { type, id: request, machineId: machine.id, terminal: id, cols: 100, rows: 30 } : { type, id: request, machineId: machine.id, terminal: id });
    await until("resposta", () => from.result(request) !== undefined);
    return from.result(request)!;
  };
  const output = (from: TestPage, id = terminal) => from.messages.flatMap((m) => (m.type === "terminal-data" && m.terminal === id ? [m.data] : [])).join("");
  const hasExited = (from: TestPage, id = terminal) => from.messages.some((m) => m.type === "terminal-exit" && m.terminal === id);
  const type = (from: TestPage, data: string, id = terminal) => from.send({ type: "terminal-input", terminal: id, data });

  test("só abre se foi liberado no servidor e com a senha confirmada", async () => {
    assert.equal(page.machine(machine.id)!.terminal!.enabled, false);
    assert.match((await ask(page, "terminal-open"))[0]!, /pmx link --terminal/);
    const allowed = await box.pmx("link", "--terminal");
    assert.match(allowed.out, /liberado/);
    await until("liberado", () => page.machine(machine.id)?.terminal?.enabled === true);

    assert.deepEqual(await ask(page, "terminal-open"), [TERMINAL_LOCKED]);
    assert.equal((await panel.request("POST", "/api/terminal/unlock", { cookie, body: { password: "outra-senha" } })).status, 400);
    assert.equal((await panel.request("POST", "/api/terminal/unlock", { body: { password: "senha-de-teste" } })).status, 401);
    assert.deepEqual(await ask(page, "terminal-open"), [TERMINAL_LOCKED]);
    assert.equal((await panel.request("POST", "/api/terminal/unlock", { cookie, body: { password: "senha-de-teste" } })).status, 200);
    assert.deepEqual(await ask(page, "terminal-open"), []);
  });

  test("o que se digita roda no servidor, e fica registrado só que o terminal foi aberto", async () => {
    await until("shell pronto", () => /[>$#] /.test(output(page)) || output(page).includes(">"));
    type(page, sum("ação"));
    await until("resposta do shell", () => output(page).includes("ação-42"));
    const rows = (await panel.request("GET", `/api/activity?machineId=${machine.id}`, { cookie })).body as Array<{ action: string; key: string; problem?: string }>;
    assert.deepEqual(rows.filter((r) => !r.problem).map((r) => [r.action, r.key]), [["terminal", ""]]);
    assert.ok(!JSON.stringify(await panel.db.activity.findMany()).includes("ação-"), "o que foi digitado não vai para o banco");
  });

  test("a página recarregada volta ao mesmo terminal, e outro login não", async () => {
    page.socket.close();
    const again = new TestPage(panel, cookie);
    assert.ok(await again.opened());
    const other = (await panel.request("POST", "/api/login", { body: { email: "ana@teste.dev", password: "senha-de-teste" } })).cookie;
    const stranger = new TestPage(panel, other);
    assert.ok(await stranger.opened());
    assert.match((await ask(stranger, "terminal-attach"))[0]!, /encerrado/);

    assert.deepEqual(await ask(again, "terminal-attach"), []);
    await until("o que já estava na tela", () => output(again).includes("ação-42"));
    assert.match((await ask(stranger, "terminal-attach"))[0]!, /encerrado/);
    type(stranger, sum("intruso"));
    type(again, sum("voltei"));
    await until("continua", () => output(again).includes("voltei-42"));
    assert.ok(!output(again).includes("intruso"));
    assert.equal(output(stranger), "");
    stranger.socket.terminate();
    page = again;
  });

  test("reiniciar a conexão de dentro do terminal não deixa o servidor fora do painel", async () => {
    type(page, `node "${CLI}" link --restart\r`);
    await until("terminal fechado com o agente", () => page.machine(machine.id)?.online === false);
    await until("de volta", () => page.machine(machine.id)?.online === true && page.machine(machine.id)?.terminal?.enabled === true);
    assert.match((await ask(page, "terminal-attach"))[0]!, /encerrado/);
  });

  test("sair da conta encerra os terminais, e a permissão pode ser tirada", async () => {
    const id = randomUUID();
    assert.deepEqual(await ask(page, "terminal-open", id), []);
    await until("shell pronto", () => output(page, id) !== "");
    type(page, "exit\r", id);
    await until("exit fecha", () => hasExited(page, id));

    // Em uma pasta escolhida. Uma que não serve cai na do usuário, sem impedir o terminal.
    const folder = fs.mkdtempSync(path.join(os.tmpdir(), "pmx-pasta-"));
    const inFolder = randomUUID();
    page.send({ type: "terminal-open", id: "pasta", machineId: machine.id, terminal: inFolder, cols: 200, rows: 30, folder });
    await until("abriu na pasta", () => page.result("pasta") !== undefined);
    assert.deepEqual(page.result("pasta"), []);
    await until("shell na pasta", () => output(page, inFolder).includes(path.basename(folder)));
    page.send({ type: "terminal-close", terminal: inFolder });
    await until("fechou", () => hasExited(page, inFolder));
    fs.rmSync(folder, { recursive: true, force: true, maxRetries: 5 });
    const lost = randomUUID();
    page.send({ type: "terminal-open", id: "perdida", machineId: machine.id, terminal: lost, cols: 80, rows: 30, folder: "/não/existe" });
    await until("abriu mesmo assim", () => page.result("perdida") !== undefined);
    assert.deepEqual(page.result("perdida"), []);
    page.send({ type: "terminal-close", terminal: lost });

    const left = randomUUID();
    assert.deepEqual(await ask(page, "terminal-open", left), []);
    const session = (await panel.request("POST", "/api/login", { body: { email: "ana@teste.dev", password: "senha-de-teste" } })).cookie;
    await panel.request("POST", "/api/logout", { cookie });
    await until("página fechada", () => page.closeCode === 4401);
    page = new TestPage(panel, session);
    assert.ok(await page.opened());
    assert.deepEqual(await ask(page, "terminal-open"), [TERMINAL_LOCKED], "a senha confirmada valia só para o outro login");
    assert.equal((await box.pmx("link", "--no-terminal")).code, 0);
    await until("sem permissão", () => page.machine(machine.id)?.terminal?.enabled === false);
  });
});

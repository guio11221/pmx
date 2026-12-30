import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { after, before, describe, test } from "node:test";
import { WebSocket } from "ws";
import { LINK_PROTOCOL, type PanelMessage } from "../../src/shared/link.ts";
import { until } from "../../test/e2e/Sandbox.ts";
import { SERVER_OFFLINE, TERMINAL_LOCKED, type NewToken } from "../shared/api.ts";
import { skip, TestPanel } from "./TestPanel.ts";

describe("conexão da PMX IDE com o servidor dela", { skip }, () => {
  const panel = new TestPanel();
  let cookie: string;
  let machineId: string;
  let agent: WebSocket;
  /** O que o painel pediu à máquina. */
  const asked: PanelMessage[] = [];
  /** A metade da máquina de cada conexão, que devolve tudo o que recebe. */
  const halves: WebSocket[] = [];
  const address = () => panel.url.replace("http", "ws");

  before(async () => {
    await panel.open();
    cookie = await panel.signUp();
    const { id, token } = (await panel.request("POST", "/api/machines", { cookie, body: { name: "srv" } })).body as NewToken;
    machineId = id;
    agent = new WebSocket(`${address()}/agent`);
    agent.on("message", (data) => {
      const message = JSON.parse(String(data)) as PanelMessage;
      asked.push(message);
      if (message.type === "editor-start") agent.send(JSON.stringify({ type: "result", id: message.id, errors: [], output: JSON.stringify({ state: "ready", token: "t" }) }));
      if (message.type === "editor-tunnel") {
        agent.send(JSON.stringify({ type: "result", id: message.id, errors: [] }));
        const half = new WebSocket(`${address()}/agent/tunnel`);
        halves.push(half);
        half.on("open", () => half.send(message.secret));
        half.on("message", (bytes) => half.send(bytes));
        half.on("error", () => {});
      }
    });
    agent.on("open", () => agent.send(JSON.stringify({ type: "hello", protocol: LINK_PROTOCOL, token, hostname: "srv", version: "1" })));
    await until("a máquina entrar", () => asked.some(({ type }) => type === "welcome"));
  });
  after(async () => {
    agent.close();
    await panel.close();
  });

  const unlock = () => panel.request("POST", "/api/terminal/unlock", { cookie, body: { password: "senha-de-teste" } });
  const open = async (options: { cookie?: string; key?: string; origin?: string; machine?: string } = {}) => {
    const { key = await panel.enter(cookie), origin = panel.url, machine = machineId } = options;
    const socket = new WebSocket(`${address()}/ide/tunnel?machineId=${machine}`, key ? ["pmx", key] : [], { headers: { cookie: options.cookie ?? cookie, origin } });
    const seen = { socket, received: Buffer.alloc(0), closed: undefined as number | undefined, opened: false };
    socket.on("open", () => (seen.opened = true));
    socket.on("message", (data) => (seen.received = Buffer.concat([seen.received, data as Buffer])));
    socket.on("close", (code) => (seen.closed = code));
    socket.on("error", () => {});
    await until("abrir ou recusar", () => seen.opened || seen.closed !== undefined);
    return seen;
  };

  test("pede a senha antes, e só para um servidor da conta", async () => {
    const start = (id: string) => panel.request("POST", "/api/ide/server", { cookie, body: { machineId: id } });
    const locked = await start(machineId);
    assert.deepEqual([locked.status, locked.body.message], [403, TERMINAL_LOCKED]);
    const early = await open();
    await until("recusar", () => early.closed !== undefined);
    assert.equal(early.closed, 4403);
    assert.ok(!asked.some(({ type }) => type.startsWith("editor-")), "a máquina nem soube");
    await unlock();
    const silent = await start(machineId);
    assert.deepEqual([silent.status, silent.body.message], [409, SERVER_OFFLINE], "a máquina entrou, e ainda não disse o que sabe fazer");
    agent.send(JSON.stringify({ type: "state", now: Date.now(), daemon: true, apps: [], events: [], terminal: { enabled: true, user: "ana", editor: true } }));
    await until("a máquina se apresentar", async () => (await start(machineId)).status === 200);
    assert.deepEqual((await start(machineId)).body, { state: "ready", token: "t" });
    assert.equal((await start("00000000-0000-4000-8000-000000000000")).status, 409);
  });

  test("sem a chave, de outro site ou com um segredo inventado, nada abre", async () => {
    for (const options of [{ key: "inventada" }, { origin: "https://site.test" }, { cookie: "pmx_session=x" }]) assert.equal((await open(options)).opened, false);
    const stranger = new WebSocket(`${address()}/agent/tunnel`);
    let closed = false;
    stranger.on("open", () => stranger.send("inventado")).on("close", () => (closed = true)).on("error", () => {});
    await until("derrubar o estranho", () => closed);
  });

  test("os bytes passam inteiros e em ordem, mesmo mandados antes de a máquina chegar", async () => {
    await unlock();
    const ide = await open();
    const sent = Array.from({ length: 40 }, () => randomBytes(256 * 1024));
    for (const part of sent) ide.socket.send(part);
    const all = Buffer.concat(sent);
    await until("tudo voltar", () => ide.received.length >= all.length);
    assert.ok(ide.received.equals(all));
    ide.socket.close();
    await until("a máquina saber", () => halves.at(-1)!.readyState === WebSocket.CLOSED);
  });

  test("quem sai da conta perde a conexão na hora, dos dois lados", async () => {
    await unlock();
    const ide = await open();
    ide.socket.send("oi");
    await until("passar", () => ide.received.length > 0);
    await panel.request("POST", "/api/logout", { cookie });
    await until("fechar", () => ide.closed !== undefined && halves.at(-1)!.readyState === WebSocket.CLOSED);
    assert.equal(ide.closed, 4401);
  });
});

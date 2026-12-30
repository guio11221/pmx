import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, test } from "node:test";
import { until } from "../../test/e2e/Sandbox.ts";
import { TERMINAL_LOCKED, type NewToken } from "../shared/api.ts";
import { IdeCodes } from "../server/auth/IdeCodes.ts";
import { deviceKey, skip, TestPage, TestPanel } from "./TestPanel.ts";

test("código da IDE: serve uma vez, vence em um minuto e cada login guarda poucos", (t) => {
  t.mock.timers.enable({ apis: ["Date"] });
  const codes = new IdeCodes();
  const target = { sessionId: "a", machineId: "m", folder: "/srv/loja" };
  const code = codes.create(target);
  assert.deepEqual(codes.take(code), target);
  assert.equal(codes.take(code), undefined);
  const late = codes.create(target);
  t.mock.timers.tick(60_000);
  assert.equal(codes.take(late), undefined);
  const many = Array.from({ length: 6 }, () => codes.create(target));
  assert.equal(codes.take(many[0]!), undefined);
  assert.ok(codes.take(many[5]!));
});

describe("abrir na IDE", { skip }, () => {
  const panel = new TestPanel();
  let cookie: string;
  let machineId: string;
  before(async () => {
    await panel.open();
    cookie = await panel.signUp();
    machineId = ((await panel.request("POST", "/api/machines", { cookie, body: { name: "srv" } })).body as NewToken).id;
  });
  after(() => panel.close());

  const link = (from = cookie, body: object = { machineId, folder: "/srv/loja" }) => panel.request("POST", "/api/ide/link", { cookie: from, body });
  const codeIn = (url: string) => new URL(url).searchParams.get("codigo")!;
  const enter = (code: string, key = deviceKey) => panel.request("POST", "/api/ide/enter", { body: { code, deviceKey: key } });
  const unlock = () => panel.request("POST", "/api/terminal/unlock", { cookie, body: { password: "senha-de-teste" } });

  test("o link só sai com a senha confirmada, e para um servidor da conta", async () => {
    const locked = await link();
    assert.deepEqual([locked.status, locked.body.message], [403, TERMINAL_LOCKED]);
    await unlock();
    const { status, body } = await link();
    assert.equal(status, 200);
    const url = new URL(body.link);
    assert.deepEqual([url.protocol, url.host, url.pathname, url.searchParams.get("painel")], ["pmx:", "pmx.ide", "/abrir", panel.url]);
    assert.equal((await link(cookie, { machineId: randomUUID(), folder: "/" })).status, 403);
    assert.equal((await link(cookie, { machineId: "x", folder: "/" })).status, 400);
    assert.equal((await panel.request("POST", "/api/ide/link", { body: { machineId, folder: "/" } })).status, 401);
  });

  test("a IDE ganha um acesso próprio, com os arquivos já liberados, e o código não serve de novo", async () => {
    await unlock();
    const code = codeIn((await link()).body.link);
    const reply = await enter(code);
    assert.equal(reply.status, 200);
    assert.deepEqual([reply.body.machineId, reply.body.folder, reply.body.user.name], [machineId, "/srv/loja", "Ana"]);
    assert.equal((await enter(code)).status, 401);
    panel.keys.set(reply.cookie, reply.body.key);
    const page = new TestPage(panel, reply.cookie);
    assert.ok(await page.opened());
    page.send({ type: "files", id: "1", machineId, request: { type: "list", path: "/srv/loja" } });
    await until("a resposta", () => page.result("1") !== undefined);
    // Não é a senha que falta: é a máquina, que neste teste nunca se conectou.
    assert.deepEqual(page.result("1"), ["A máquina está desconectada."]);

    const list = (await panel.request("GET", "/api/sessions", { cookie })).body as Array<{ id: string; current: boolean }>;
    assert.equal(list.length, 2);
    await panel.request("DELETE", `/api/sessions/${list.find((s) => !s.current)!.id}`, { cookie });
    await until("sair", () => page.closeCode !== undefined);
    assert.equal(page.closeCode, 4401);
  });

  test("o ponto do código chega à IDE sem passar pelo link, e só se estiver inteiro", async () => {
    await unlock();
    const place = { path: "/srv/loja/src/pedido.js", line: 5, column: 3, key: "loja/api" };
    const { body } = await link(cookie, { machineId, folder: "/srv/loja", place });
    assert.ok(!decodeURIComponent(body.link).includes("pedido"));
    assert.deepEqual((await enter(codeIn(body.link))).body.place, place);
    assert.equal((await enter(codeIn((await link()).body.link))).body.place, undefined);
    for (const wrong of [{ ...place, line: 0 }, { ...place, line: "5; x" }, { path: "/a", line: 1 }]) assert.equal((await link(cookie, { machineId, folder: "/", place: wrong })).status, 400, JSON.stringify(wrong));
  });

  test("um código sem chave, inventado ou de quem já saiu não entra", async () => {
    await unlock();
    assert.equal((await enter(codeIn((await link()).body.link), "x")).status, 400);
    assert.equal((await enter("inventado")).status, 401);
    const code = codeIn((await link()).body.link);
    await panel.request("POST", "/api/logout", { cookie });
    assert.equal((await enter(code)).status, 401);
  });
});

import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { skip, TestPage, TestPanel } from "./TestPanel.ts";

describe("login", { skip }, () => {
  const panel = new TestPanel();
  let cookie = "";
  before(() => panel.open());
  after(() => panel.close());

  test("só a primeira conta pode ser criada pela página, mesmo com pedidos juntos", async () => {
    assert.deepEqual((await panel.request("GET", "/api/session")).body, { setup: true });
    const short = await panel.request("POST", "/api/setup", { body: { name: "Ana", email: "a@b.c", password: "curta" } });
    assert.equal(short.status, 400);
    const create = (email: string) => panel.request("POST", "/api/setup", { body: { name: "Ana", email, password: "senha-de-teste" } });
    const replies = await Promise.all([create("Ana@Teste.dev"), create("ana@teste.dev"), create("outra@teste.dev")]);
    assert.deepEqual(replies.map((r) => r.status).sort(), [200, 409, 409]);
    const created = replies.find((r) => r.status === 200)!;
    cookie = created.cookie;
    assert.match(created.setCookie, /HttpOnly/);
    assert.match(created.setCookie, /SameSite=Strict/);
    const [user] = await panel.db.user.findMany();
    assert.ok(!user!.passwordHash.includes("senha"));
    const [session] = await panel.db.session.findMany();
    assert.ok(!cookie.includes(session!.tokenHash), "o banco não guarda o valor do cookie");
  });

  test("sem login ou vindo de outro site, nada passa", async () => {
    assert.equal((await panel.request("POST", "/api/machines", { body: { name: "x" } })).status, 401);
    assert.equal((await panel.request("POST", "/api/machines", { body: { name: "x" }, cookie: "pmx_session=errado" })).status, 401);
    assert.equal((await panel.request("POST", "/api/machines", { body: { name: "x" }, cookie, origin: "https://site.test" })).status, 403);
    assert.equal(await new TestPage(panel, "").opened(), false);
    assert.equal(await new TestPage(panel, cookie, "https://site.test").opened(), false);
  });

  test("trocar a senha tira os outros navegadores, inclusive os que estão abertos", async () => {
    const email = (await panel.db.user.findFirst())!.email;
    const login = (password: string) => panel.request("POST", "/api/login", { body: { email: email.toUpperCase(), password } });
    const other = await login("senha-de-teste");
    assert.equal(other.status, 200);
    const page = new TestPage(panel, other.cookie);
    assert.equal(await page.opened(), true);
    const change = (current: string) => panel.request("POST", "/api/password", { cookie, body: { current, next: "outra-senha-boa" } });
    assert.equal((await change("errada")).status, 400);
    assert.equal((await change("senha-de-teste")).status, 200);
    assert.equal((await panel.request("GET", "/api/session", { cookie: other.cookie })).body.user, undefined);
    assert.ok((await panel.request("GET", "/api/session", { cookie })).body.user);
    await new Promise((r) => setTimeout(r, 200));
    assert.equal(page.closeCode, 4401);
    assert.equal((await login("senha-de-teste")).status, 401);
  });

  test("muitas senhas erradas bloqueiam as próximas tentativas", async () => {
    const tries = await Promise.all(Array.from({ length: 12 }, () => panel.request("POST", "/api/login", { body: { email: "ana@teste.dev", password: "errada" } })));
    assert.ok(tries.some((r) => r.status === 429));
    assert.ok(tries.every((r) => r.status === 429 || r.status === 401));
  });
});

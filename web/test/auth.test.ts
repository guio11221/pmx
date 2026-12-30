import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { after, before, describe, test } from "node:test";
import { matchTotp, stepAt, totpCode } from "../server/auth/totp.ts";
import { passwordProblem } from "../shared/password.ts";
import { deviceKey, signChallenge, skip, TestPage, TestPanel } from "./TestPanel.ts";

test("os códigos são os da RFC 6238, com um período de folga", () => {
  const secret = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ";
  assert.equal(totpCode(secret, stepAt(59_000)), "287082");
  assert.equal(totpCode(secret, stepAt(1_111_111_109_000)), "081804");
  assert.equal(matchTotp(secret, "287082", 89_000), 1);
  assert.equal(matchTotp(secret, "287082", 120_000), undefined);
});

test("senhas fáceis são recusadas", () => {
  const known = ["Guilherme Souza", "gui.souza@teste.dev"];
  for (const weak of ["curta", "1234567890", "aaaaaaaaaaaa", "Senha12345", "guilherme123", "Souza@123456"]) assert.ok(passwordProblem(weak, known), weak);
  for (const good of ["cavalo-bateria-grampo", "xK9#mQ2$vL7p", "o rato roeu a roupa"]) assert.equal(passwordProblem(good, known), undefined, good);
});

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

  test("o cookie copiado não abre nada sem a chave da tela", async () => {
    const seen = await panel.request("GET", "/api/session", { cookie });
    assert.deepEqual(Object.keys(seen.body).sort(), ["challenge", "setup"], "nem o nome da conta aparece");
    // Toda rota que existe no código, para uma nova não nascer aberta.
    const dir = path.join(import.meta.dirname, "..", "server", "routes");
    const routes = fs.readdirSync(dir).flatMap((file) => [...fs.readFileSync(path.join(dir, file), "utf8").matchAll(/app\.(get|post|put|delete)(?:<.*>)?\(\s*"(\/api\/[^"]+)"/g)].map((m) => [m[1]!.toUpperCase(), m[2]!.replaceAll(/:\w+/g, "x")] as const));
    const closed = routes.filter(([, route]) => !["/api/session", "/api/setup", "/api/login", "/api/logout", "/api/enter", "/api/invite", "/api/invite/accept", "/api/ide/enter"].includes(route));
    assert.ok(closed.length > 20, `só ${closed.length} rotas achadas`);
    for (const [method, route] of closed) {
      for (const as of [{}, { cookie, key: "" }, { cookie, key: "inventada" }, { key: panel.keys.get(cookie)! }]) {
        assert.equal((await panel.request(method, route, as)).status, 401, `${method} ${route} ${JSON.stringify(Object.keys(as))}`);
      }
    }
    assert.equal(await new TestPage(panel, cookie, panel.url, "").opened(), false);
    assert.equal(await new TestPage(panel, cookie, panel.url, "inventada").opened(), false);
    assert.equal(await new TestPage(panel, cookie).opened(), true);
  });

  test("a chave só sai para o navegador que fez o login, e o desafio vale uma vez", async () => {
    const challenge = async () => (await panel.request("GET", "/api/session", { cookie })).body.challenge as string;
    const enter = (body: object, as = cookie) => panel.request("POST", "/api/enter", { cookie: as, body });
    const thief = generateKeyPairSync("ec", { namedCurve: "P-256" }).privateKey;
    const [first, second, third] = [await challenge(), await challenge(), await challenge()];
    assert.equal((await enter({ challenge: first, signature: signChallenge(first, thief) })).status, 401);
    assert.equal((await enter({ challenge: first, signature: signChallenge(first) })).status, 401, "a tentativa errada gastou o desafio");
    assert.equal((await enter({ challenge: second })).status, 401);
    assert.equal((await enter({ challenge: "inventado", signature: signChallenge("inventado") })).status, 401);
    const right = await enter({ challenge: third, signature: signChallenge(third) });
    assert.equal(right.status, 200);
    assert.equal((await enter({ challenge: third, signature: signChallenge(third) })).status, 401, "repetido");
    // A chave de um login não serve em outro.
    const { email } = (await panel.db.user.findFirst())!;
    const other = await panel.request("POST", "/api/login", { body: { email, password: "senha-de-teste" } });
    assert.equal(other.status, 200);
    assert.equal((await panel.request("GET", "/api/sessions", { cookie: other.cookie, key: right.body.key })).status, 401);
    await panel.request("POST", "/api/logout", { cookie: other.cookie });
    for (const bad of [undefined, "abc", deviceKey.slice(4)]) {
      assert.equal((await panel.request("POST", "/api/login", { body: { email, password: "senha-de-teste", deviceKey: bad } })).status, 400);
    }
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
    assert.equal((await panel.request("GET", "/api/session", { cookie: other.cookie })).body.challenge, undefined);
    assert.ok((await panel.request("GET", "/api/session", { cookie })).body.challenge);
    await new Promise((r) => setTimeout(r, 200));
    assert.equal(page.closeCode, 4401);
    assert.equal((await login("senha-de-teste")).status, 401);
  });

  test("o acesso dura o que foi pedido, e dá para ver e encerrar cada um", async () => {
    const login = (remember?: boolean) => panel.request("POST", "/api/login", { ip: "203.0.113.7", body: { email: "ana@teste.dev", password: "outra-senha-boa", remember } });
    await panel.db.user.updateMany({ data: { email: "ana@teste.dev" } });
    const [short, long] = [await login(), await login(true)];
    assert.doesNotMatch(short.setCookie, /Expires/i);
    assert.match(long.setCookie, /Expires/i);
    const list = await panel.request("GET", "/api/sessions", { cookie });
    assert.equal(list.body.length, 3);
    assert.equal(list.body.filter((s: { current: boolean }) => s.current).length, 1);
    assert.equal(list.body.filter((s: { ip: string }) => s.ip === "203.0.113.7").length, 2);
    const own = (await panel.request("GET", "/api/sessions", { cookie: short.cookie })).body.find((s: { current: boolean }) => s.current);
    assert.equal((await panel.request("DELETE", `/api/sessions/${own.id}`, { cookie })).status, 200);
    assert.equal((await panel.request("GET", "/api/sessions", { cookie: short.cookie })).status, 401);
    // Uma semana sem uso encerra até o acesso longo.
    await panel.db.session.updateMany({ where: { expiresAt: { gt: new Date(Date.now() + 86_400_000 * 20) } }, data: { lastSeenAt: new Date(Date.now() - 86_400_000 * 8) } });
    assert.equal((await panel.request("GET", "/api/sessions", { cookie: long.cookie })).status, 401);
    assert.equal((await panel.request("GET", "/api/sessions", { cookie })).status, 200);
  });

  test("com duas etapas, a senha sozinha não entra, e cada código vale uma vez", async () => {
    const post = (route: string, body: object) => panel.request("POST", route, { cookie, body });
    const password = "outra-senha-boa";
    const login = (code?: string, ip = "203.0.113.8") => panel.request("POST", "/api/login", { ip, body: { email: "ana@teste.dev", password, code } });
    const other = await login();
    assert.equal((await post("/api/two-factor/start", { password: "errada" })).status, 400);
    const { secret } = (await post("/api/two-factor/start", { password })).body;
    assert.equal((await post("/api/two-factor/confirm", { code: "abc" })).status, 400);
    assert.equal((await login()).body.needsCode, undefined, "só liga depois do primeiro código certo");
    const step = stepAt(Date.now());
    const { recovery } = (await post("/api/two-factor/confirm", { code: totpCode(secret, step) })).body;
    assert.equal(recovery.length, 8);
    assert.equal((await panel.request("GET", "/api/sessions", { cookie: other.cookie })).status, 401, "quem entrou só com a senha sai");

    const half = await login();
    assert.deepEqual([half.body, half.setCookie], [{ setup: false, needsCode: true }, ""]);
    assert.equal((await login(totpCode(secret, step))).status, 401, "o código já usado");
    const next = totpCode(secret, step + 1);
    const twice = await Promise.all([login(next), login(next)]);
    assert.deepEqual(twice.map((r) => r.status).sort(), [200, 401]);
    assert.equal((await login(recovery[0].toLowerCase())).status, 200);
    assert.equal((await login(recovery[0])).status, 401);

    assert.equal((await post("/api/two-factor/remove", { password, code: "000" })).status, 400);
    assert.equal((await post("/api/two-factor/remove", { password, code: recovery[1] })).status, 200);
    assert.ok((await login()).body.user);
  });

  test("trocar de endereço, ou inventar um, não dá tentativas sem fim", async () => {
    const login = (ip: string, email: string) => panel.request("POST", "/api/login", { ip, body: { email, password: "errada" } });
    // O proxy põe o endereço real no fim: o que o visitante escreveu antes não conta.
    const forged = await Promise.all(Array.from({ length: 11 }, (_, i) => login(`198.51.100.${i}, 203.0.113.9`, "x@teste.dev")));
    assert.equal(forged.filter((r) => r.status === 429).length, 1);
    const spread = await Promise.all(Array.from({ length: 51 }, (_, i) => login(`192.0.2.${i}`, "alvo@teste.dev")));
    assert.equal(spread.filter((r) => r.status === 429).length, 1);
  });

  test("muitas senhas erradas bloqueiam as próximas tentativas", async () => {
    const tries = await Promise.all(Array.from({ length: 12 }, () => panel.request("POST", "/api/login", { body: { email: "ana@teste.dev", password: "errada" } })));
    assert.ok(tries.some((r) => r.status === 429));
    assert.ok(tries.every((r) => r.status === 429 || r.status === 401));
  });
});

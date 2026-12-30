import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { after, before, describe, test } from "node:test";
import { skip, TestPanel } from "./TestPanel.ts";

const isBuilt = fs.existsSync(path.join(import.meta.dirname, "..", "dist", "index.html"));

describe("endereços da página", { skip: skip || (isBuilt ? false : "compile a página com npm run build") }, () => {
  const panel = new TestPanel();
  before(() => panel.open());
  after(() => panel.close());

  const ask = (route: string, accept = "text/html,*/*", method = "GET") => fetch(panel.url + route, { method, headers: { accept, origin: panel.url } });

  test("cada tela abre direto pelo próprio endereço, mesmo ao recarregar", async () => {
    for (const route of ["/", "/projects", "/projects/abc/loja/apps/api/logs", "/files/abc?folder=C%3A%5Cloja", "/apis"]) {
      const reply = await ask(route);
      assert.equal(reply.status, 200, route);
      assert.match(await reply.text(), /<div id="root">/, route);
      assert.ok(reply.headers.get("content-security-policy"), route);
    }
  });

  test("o que não é tela continua respondendo que não existe", async () => {
    for (const route of ["/api/nada", "/assets/nada.js", "/pdf/nada.js"]) assert.equal((await ask(route)).status, 404, route);
    assert.equal((await ask("/projects", "application/json")).status, 404);
    assert.equal((await ask("/projects", undefined, "POST")).status, 404);
  });
});

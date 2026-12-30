import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { parseAddress } from "../src/address.ts";
import { explain, findPanel } from "../src/findPanel.ts";
import { placeOf } from "../src/links.ts";
import { Settings } from "../src/Settings.ts";

test("endereço: aceita como a pessoa digita e guarda só a origem", () => {
  assert.equal(parseAddress(" pmx.exemplo.com "), "https://pmx.exemplo.com");
  assert.equal(parseAddress("https://pmx.exemplo.com/projects?a=1"), "https://pmx.exemplo.com");
  assert.equal(parseAddress("localhost:7690"), "http://localhost:7690");
  assert.equal(parseAddress("127.0.0.1:7690/"), "http://127.0.0.1:7690");
  assert.equal(parseAddress("http://192.168.0.5:7690"), "http://192.168.0.5:7690");
});

test("endereço: fora deste computador, só sem https se for pedido", () => {
  assert.equal(parseAddress("192.168.0.5:7690"), "https://192.168.0.5:7690");
  assert.equal(parseAddress("localhost.exemplo.com"), "https://localhost.exemplo.com");
});

test("endereço: recusa o que não é um site", () => {
  for (const text of ["", "   ", "file:///C:/pasta", "ftp://a.com", "https://ana:senha@pmx.com", "http://", "a b"]) assert.equal(parseAddress(text), undefined, text);
});

test("links: só o painel abre na janela", () => {
  const panel = "https://pmx.exemplo.com";
  assert.equal(placeOf("https://pmx.exemplo.com/projects", panel), "inside");
  for (const url of ["https://github.com/a/b", "http://pmx.exemplo.com/", "https://pmx.exemplo.com:8443/", "https://pmx.exemplo.com.outro.com/", "mailto:a@b.com"]) assert.equal(placeOf(url, panel), "outside", url);
});

test("links: dos editores, só arquivos e pastas", () => {
  const panel = "https://pmx.exemplo.com";
  for (const url of ["vscode://file/C:/loja/a.ts:4", "vscode://vscode-remote/ssh-remote+loja/srv/loja", "cursor://file/srv/a"]) assert.equal(placeOf(url, panel), "outside", url);
  for (const url of ["vscode://alguma.extensao/rodar", "file:///C:/pasta/programa.exe", "steam://run/1", "data:text/plain,a", "nada"]) assert.equal(placeOf(url, panel), "blocked", url);
});

const answering = (body: string, status = 200) => async (url: string) => ({ status, url, body });

test("procurar o painel: reconhece o PMX e explica o que não é", async () => {
  assert.equal(await findPanel("https://a.com", answering('{"setup":false}')), "https://a.com");
  assert.equal(await findPanel("http://a.com", async () => ({ status: 200, url: "https://a.com/api/session", body: '{"setup":true}' })), "https://a.com");
  await assert.rejects(findPanel("https://a.com", answering("<html>")), /não é um painel/);
  await assert.rejects(findPanel("https://a.com", answering("null")), /não é um painel/);
  await assert.rejects(findPanel("https://a.com", answering("Bad Gateway", 502)), /desligado \(erro 502\)/);
  await assert.rejects(findPanel("https://a.com", async () => { throw new Error("net::ERR_NAME_NOT_RESOLVED"); }), /não existe/);
  assert.match(explain("https://a.com", "ERR_CONNECTION_REFUSED"), /Sem resposta/);
});

test("configurações: voltam ao abrir de novo, e um arquivo estragado não impede de abrir", (t) => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), "pmx-desktop-"));
  t.after(() => fs.rmSync(folder, { recursive: true, force: true }));
  const bounds = { x: -10, y: 5, width: 900, height: 700 };
  new Settings(folder).save({ address: "https://a.com" });
  new Settings(folder).save({ bounds, maximized: true });
  const again = new Settings(folder);
  assert.deepEqual([again.address, again.bounds, again.maximized], ["https://a.com", bounds, true]);
  for (const text of ["{", "null", '{"address":"file:///C:/","bounds":{"x":"1"},"maximized":1}']) {
    fs.writeFileSync(path.join(folder, "settings.json"), text);
    const broken = new Settings(folder);
    assert.deepEqual([broken.address, broken.bounds, broken.maximized], [undefined, undefined, false], text);
  }
});

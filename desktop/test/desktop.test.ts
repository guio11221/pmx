import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test, type TestContext } from "node:test";
import { ideLink } from "../../web/shared/ide.ts";
import { isPage, isUnsafe, linkIn, opensOutside, parseLink } from "../src/links.ts";
import { servePage } from "../src/pageFiles.ts";
import { Settings } from "../src/Settings.ts";

const CODE = "a".repeat(43);

function temporary(t: TestContext): string {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), "pmx-ide-"));
  t.after(() => fs.rmSync(folder, { recursive: true, force: true }));
  return folder;
}

test("link: lê o que o painel gera, mesmo com a barra que alguns navegadores põem", () => {
  const link = ideLink("https://pmx.exemplo.com", CODE);
  assert.deepEqual(parseLink(link), { panel: "https://pmx.exemplo.com", code: CODE });
  assert.deepEqual(parseLink(link.replace("abrir?", "abrir/?")), { panel: "https://pmx.exemplo.com", code: CODE });
  assert.equal(linkIn(["C:\\electron.exe", "--flag", link]), link);
  assert.equal(linkIn(["C:\\electron.exe", "D:\\pmx"]), undefined);
});

test("link: recusa o que não aponta para um painel", () => {
  const wrong = [
    "pmx://abrir", `pmx://apagar?painel=https://a.com&codigo=${CODE}`, `pmx://abrir?painel=file:///C:/&codigo=${CODE}`, `pmx://abrir?painel=https://ana:x@a.com&codigo=${CODE}`,
    "pmx://abrir?painel=https://a.com&codigo=curto", `pmx://abrir?painel=https://a.com&codigo=${CODE}%0A`, `https://abrir?painel=https://a.com&codigo=${CODE}`, "nada",
  ];
  for (const link of wrong) assert.equal(parseLink(link), undefined, link);
});

test("endereços: só a própria página fica na janela, e só sites e email saem dela", () => {
  assert.ok(isPage("pmx-page://ide/files/1?folder=a"));
  for (const url of ["pmx-page://ide.outro/", "https://ide/", "pmx-page://outra/"]) assert.ok(!isPage(url), url);
  for (const url of ["https://a.com", "mailto:a@b.com"]) assert.ok(opensOutside(url), url);
  for (const url of ["file:///C:/a.exe", "vscode://file/a", "steam://run/1", "nada"]) assert.ok(!opensOutside(url), url);
  assert.deepEqual(["http://localhost:7690", "http://192.168.0.5", "https://a.com"].map(isUnsafe), [false, true, false]);
});

test("página: entrega os arquivos dela, e nada fora da pasta", async (t) => {
  const folder = temporary(t);
  fs.mkdirSync(path.join(folder, "dist", "assets"), { recursive: true });
  fs.writeFileSync(path.join(folder, "segredo.js"), "x");
  fs.writeFileSync(path.join(folder, "dist", "ide.html"), "a página");
  fs.writeFileSync(path.join(folder, "dist", "assets", "a.js"), "1");
  const ask = async (route: string) => {
    const reply = await servePage(`pmx-page://ide${route}`, path.join(folder, "dist"));
    return [reply.status, await reply.text(), reply.headers.get("content-type")];
  };
  assert.deepEqual(await ask("/files/1?folder=/srv"), [200, "a página", "text/html; charset=utf-8"]);
  assert.deepEqual(await ask("/assets/a.js"), [200, "1", "text/javascript"]);
  for (const route of ["/assets/nada.js", "/assets/..%2F..%2Fsegredo.js", "/assets/..%5C..%5Csegredo.js"]) assert.equal((await ask(route))[0], 404, route);
});

test("configurações: voltam ao abrir de novo, e um arquivo estragado não impede de abrir", (t) => {
  const folder = temporary(t);
  const bounds = { x: -10, y: 5, width: 900, height: 700 };
  const place = (name: string) => ({ panel: "https://a.com", machineId: "1", machineName: "srv", folder: `/srv/${name}` });
  const settings = new Settings(folder);
  settings.trust("https://a.com");
  settings.saveWindow(bounds, true);
  for (const name of ["loja", "blog", "loja"]) settings.remember(place(name));
  const again = new Settings(folder);
  assert.deepEqual([again.bounds, again.maximized, again.trusts("https://a.com"), again.trusts("https://b.com")], [bounds, true, true, false]);
  assert.deepEqual(again.recent, [place("loja"), place("blog")]);
  for (const text of ["{", "null", '{"trusted":"x","recent":[1,{"panel":"file:///"}],"bounds":{"x":"1"},"maximized":1}']) {
    fs.writeFileSync(path.join(folder, "settings.json"), text);
    const broken = new Settings(folder);
    assert.deepEqual([broken.recent, broken.bounds, broken.maximized, broken.trusts("x")], [[], undefined, false, false], text);
  }
});

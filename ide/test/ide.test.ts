import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import type { LinkEditor } from "../../src/shared/link.ts";
import { SERVER_OFFLINE, TERMINAL_LOCKED } from "../../web/shared/api.ts";
import { ideLink } from "../../web/shared/ide.ts";
import { authorityOf, isUnsafe, parseLink, toUriPath } from "../extension/src/link.ts";
import { Refused } from "../extension/src/PanelAccess.ts";
import { waitServer } from "../extension/src/waitServer.ts";
import { addLoading, brandProduct } from "../brand.ts";
import { renewDate } from "../prepareApp.ts";

const CODE = "a".repeat(43);

test("link: a extensão lê o que o painel gera, e o VS Code sabe entregá-lo a ela", () => {
  const url = new URL(ideLink("https://pmx.exemplo.com", CODE));
  assert.deepEqual([url.protocol, url.host], ["pmx:", "pmx.ide"]);
  assert.deepEqual(parseLink(url.pathname, url.search.slice(1)), { panel: "https://pmx.exemplo.com", code: CODE });
});

test("link: recusa o que não aponta para um painel", () => {
  const query = (painel: string, codigo = CODE) => new URLSearchParams({ painel, codigo }).toString();
  assert.equal(parseLink("/apagar", query("https://a.com")), undefined);
  for (const wrong of ["", query("file:///C:/"), query("https://ana:x@a.com"), query("https://a.com", "curto"), query("nada")]) assert.equal(parseLink("/abrir", wrong), undefined, wrong);
  assert.deepEqual(["http://localhost:7690", "http://192.168.0.5", "https://a.com"].map(isUnsafe), [false, true, false]);
});

test("servidor: cada um tem um nome, sempre o mesmo, que o VS Code aceita", () => {
  const name = authorityOf("https://a.com", "1");
  assert.match(name, /^pmx\+[0-9a-f]{24}$/);
  assert.equal(authorityOf("https://a.com", "1"), name);
  assert.notEqual(authorityOf("https://b.com", "1"), name);
  assert.notEqual(authorityOf("https://a.com", "2"), name);
});

test("pasta: vale a do Windows e a do Linux", () => {
  assert.equal(toUriPath("C:\\srv\\loja"), "/C:/srv/loja");
  assert.equal(toUriPath("/srv/loja"), "/srv/loja");
  // No Linux, a barra invertida pode fazer parte do nome.
  assert.equal(toUriPath("/srv/a\\b"), "/srv/a\\b");
});

test("base: ganha o nosso nome e o acesso da extensão, sem perder o resto nem se atualizar sozinha", () => {
  const branded = brandProduct({ nameShort: "VSCodium", updateUrl: "https://x", commit: "abc", extensionEnabledApiProposals: { outra: ["x"] } });
  assert.deepEqual([branded.nameShort, branded.urlProtocol, branded.commit, "updateUrl" in branded], ["PMX IDE", "pmx", "abc", false]);
  assert.deepEqual(branded.extensionEnabledApiProposals, { outra: ["x"], "pmx.ide": ["resolvers"] });
});

test("abertura: a tela entra no começo da página, e uma base diferente não passa em silêncio", () => {
  assert.equal(addLoading('<body aria-label="">\n</body>', "<p>$&</p>"), '<body aria-label="">\n<p>$&</p>\n</body>');
  assert.throws(() => addLoading("<main></main>", "<p></p>"), /tela de abertura/);
});

test("base: cada montagem tem a própria data, sem mexer no que liga a IDE ao servidor", (t) => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), "pmx-ide-"));
  t.after(() => fs.rmSync(folder, { recursive: true, force: true }));
  const file = path.join(folder, "product.json");
  fs.writeFileSync(file, JSON.stringify({ version: "1", commit: "abc", date: "2026-10-22T17:23:22Z" }));
  renewDate(folder, new Date(0));
  assert.deepEqual(JSON.parse(fs.readFileSync(file, "utf8")), { version: "1", commit: "abc", date: "1970-01-01T00:00:00.000Z" });
});

test("espera: um servidor que está voltando não deixa a janela sem o projeto", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"] });
  const ready = { state: "ready", token: "t" } as LinkEditor;
  /** Cada passo é uma resposta do painel. A última se repete. */
  const run = async (...answers: Array<LinkEditor | Error>) => {
    const said: string[] = [];
    let unlocked = 0;
    let result: unknown;
    const server = async () => {
      const answer = answers.length > 1 ? answers.shift()! : answers[0]!;
      if (answer instanceof Error) throw answer;
      return answer;
    };
    waitServer({ server }, { report: (message) => said.push(message), unlock: async () => void unlocked++ }).then((r) => (result = r), (e: Error) => (result = e.message));
    let seconds = 0;
    for (; result === undefined && seconds < 200; seconds++) {
      for (let i = 0; i < 20; i++) await Promise.resolve();
      if (result === undefined) t.mock.timers.tick(1000);
    }
    return { result, said, unlocked, seconds };
  };
  const offline = new Refused(409, SERVER_OFFLINE);
  const back = await run(offline, offline, new Error("Sem resposta."), { state: "installing", percent: 5 } as LinkEditor, new Refused(403, TERMINAL_LOCKED), ready);
  assert.equal(back.result, ready);
  assert.equal(back.unlocked, 1);
  assert.deepEqual(back.said, [`${SERVER_OFFLINE} Tentando de novo…`, "Sem resposta. Tentando de novo…", "preparando o servidor, só na primeira vez (5%)"]);
  const gone = await run(offline);
  assert.equal(gone.result, SERVER_OFFLINE);
  assert.ok(gone.seconds >= 60 && gone.seconds < 65, `desistiu em ${gone.seconds} s`);
  assert.equal((await run(new Refused(401, "terminou"))).seconds, 1, "sem acesso, não adianta esperar");
});

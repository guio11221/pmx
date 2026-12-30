import assert from "node:assert/strict";
import { test } from "node:test";
import { ideLink } from "../../web/shared/ide.ts";
import { authorityOf, isUnsafe, parseLink, toUriPath } from "../extension/src/link.ts";
import { brandProduct } from "../brand.ts";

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

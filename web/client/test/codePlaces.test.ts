import assert from "node:assert/strict";
import { test } from "node:test";
import "./aliases.ts";

const { fullPath, originalPlace, ownPlace, placesIn } = await import("../src/lib/codePlaces.ts");

const found = (text: string) => placesIn(text).map(({ path, line, column }) => [path, line, column]);

test("acha arquivo e linha nas pilhas de cada linguagem", () => {
  assert.deepEqual(found("    at abrir (/srv/loja/src/a.js:12:7)"), [["/srv/loja/src/a.js", 12, 7]]);
  assert.deepEqual(found("    at /srv/loja/a.js:3:1"), [["/srv/loja/a.js", 3, 1]]);
  assert.deepEqual(found("    at abrir (/srv/minha loja/a.js:3:5)"), [["/srv/minha loja/a.js", 3, 5]]);
  assert.deepEqual(found("    at file:///D:/loja/a%20b.mjs:3:5"), [["D:/loja/a b.mjs", 3, 5]]);
  assert.deepEqual(found("    at abrir (D:\\loja\\src\\a.js:3:5)"), [["D:\\loja\\src\\a.js", 3, 5]]);
  assert.deepEqual(found('  File "/srv/loja/app.py", line 42, in abrir'), [["/srv/loja/app.py", 42, undefined]]);
  assert.deepEqual(found("PHP Fatal error: x in /srv/loja/a.php on line 9"), [["/srv/loja/a.php", 9, undefined]]);
  assert.deepEqual(found("   at Loja.Abrir() in D:\\loja\\Pedido.cs:line 42"), [["D:\\loja\\Pedido.cs", 42, undefined]]);
  assert.deepEqual(found("src/a.ts(4,8): error TS2322"), [["src/a.ts", 4, 8]]);
  assert.deepEqual(found("./main.go:10 +0x1d"), [["./main.go", 10, undefined]]);
});

test("não confunde endereços, horas e módulos do Node com arquivos", () => {
  for (const text of ["GET http://loja.com/js/app.js:80 200", "10:42:07 pronto", "at node:internal/main.js:5:1", '  File "<string>", line 1', "porta 127.0.0.1:3000", "/srv/loja/a.js sem linha"]) assert.deepEqual(found(text), [], text);
});

test("o trecho clicável é só o caminho com a linha", () => {
  const text = "at abrir (/srv/a.js:12:7)";
  const [place] = placesIn(text);
  assert.equal(text.slice(place!.start, place!.end), "/srv/a.js:12:7");
});

test("um texto enorme não trava a tela", () => {
  const start = performance.now();
  for (const piece of ["a/", "/a", "(/a ", " in /a", "../", "File \"a"]) placesIn(piece.repeat(20_000));
  assert.ok(performance.now() - start < 2000);
});

test("o caminho relativo parte de onde o app roda", () => {
  assert.equal(fullPath("../lib/./a.js", "/srv/loja/api"), "/srv/loja/lib/a.js");
  assert.equal(fullPath("src/a.js", "D:\\loja"), "D:\\loja\\src\\a.js");
  assert.equal(fullPath("src/a.js", undefined), undefined);
});

test("prefere o código do projeto ao das bibliotecas", () => {
  const stack = "Error: x\n    at q (/srv/loja/node_modules/pg/client.js:5:1)\n    at abrir (/srv/loja/src/a.js:12:7)\n    at main (/srv/loja/src/b.js:1:1)";
  assert.equal(ownPlace(stack, "/srv/loja")?.path, "/srv/loja/src/a.js");
  assert.equal(ownPlace("    at q (/srv/loja/node_modules/pg/client.js:5:1)", "/srv/loja"), undefined);
  const python = 'Traceback (most recent call last):\n  File "/srv/loja/main.py", line 1, in <module>\n  File "/srv/loja/banco.py", line 8, in abrir\nValueError: x';
  assert.equal(ownPlace(python, "/srv/loja")?.path, "/srv/loja/banco.py");
});

test("volta do JavaScript compilado ao TypeScript, pelo mapa", () => {
  // O que o tsc gera para: export function abrir(p: Pedido): void { const total: number = p.id; if (total) throw new Error("falhou"); }
  const map = { sources: ["../src/a.ts"], mappings: "AAEA,MAAM,UAAU,KAAK,CAAC,CAAS;IAC7B,MAAM,KAAK,GAAW,CAAC,CAAC,EAAE,CAAC;IAC3B,IAAI,KAAK;QAAE,MAAM,IAAI,KAAK,CAAC,QAAQ,CAAC,CAAC;AACvC,CAAC" };
  assert.deepEqual(originalPlace(map, { path: "/srv/loja/dist/a.js", line: 4, column: 15 }, "/srv/loja"), { path: "/srv/loja/src/a.ts", line: 5, column: 20 });
  assert.equal(originalPlace(map, { path: "/srv/loja/dist/a.js", line: 999 }, "/srv/loja"), undefined);
});

test("entende os nomes que o webpack dá", () => {
  const map = { sources: ["webpack://loja/./src/a.ts?1f2e"], mappings: "AAAA" };
  assert.equal(originalPlace(map, { path: "/srv/loja/dist/main.js", line: 1 }, "/srv/loja")?.path, "/srv/loja/src/a.ts");
  assert.equal(originalPlace({ ...map, sources: ["webpack://loja/webpack/bootstrap"] }, { path: "/srv/loja/dist/main.js", line: 1 }, "/srv/loja"), undefined);
});

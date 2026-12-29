import assert from "node:assert/strict";
import { test } from "node:test";
import "./aliases.ts";

const { isSecret, isVar, parseEnv, writeEnv } = await import("../src/lib/env.ts");
const { bytes, crumbsOf, fromEditor, joinPath, splitPath } = await import("../src/lib/files.ts");
const read = (text: string) => Object.fromEntries(parseEnv(text).filter(isVar).map((v) => [v.name, v.value]));
const change = (text: string, name: string, value: string) => writeEnv(parseEnv(text).map((p) => (isVar(p) && p.name === name ? { ...p, value } : p)));

const FILE = `# banco
DB_URL=postgres://ana:s#nha@db/loja # produção
export PORTA = 3000

VAZIA=
ASPAS="com espaço # e \\"aspas\\""  # nota
CHAVE='-----BEGIN-----
linha 2
-----END-----'
isto não é uma variável
FIM=x`;

test(".env: lê como o dotenv, e o que não mudou fica igual", () => {
  assert.deepEqual(read(FILE), { DB_URL: "postgres://ana:s", PORTA: "3000", VAZIA: "", ASPAS: 'com espaço # e \\"aspas\\"', CHAVE: "-----BEGIN-----\nlinha 2\n-----END-----", FIM: "x" });
  for (const text of [FILE, FILE.replaceAll("\n", "\r\n"), "", "\n\n", "A=1", "\uFEFFA=1\n", "A='aberta\nB=2\n"]) assert.equal(writeEnv(parseEnv(text)), text);
});

test(".env: muda só o valor pedido, com aspas quando precisa", () => {
  assert.equal(change(FILE, "PORTA", "4000"), FILE.replace("PORTA = 3000", "PORTA=4000"));
  assert.equal(change("A=1 # nota\r\nB=2\r\n", "A", "com espaço"), "A='com espaço' # nota\r\nB=2\r\n");
  assert.equal(change('A="x"\n', "A", "it's"), 'A="it\'s"\n');
  for (const value of ["it's", 'a "b"', "a#b", "duas\nlinhas", "$HOME", "", "c:\\novo", " borda "]) assert.equal(read(change("A=1\nB=2", "A", value)).A, value, value);
  assert.throws(() => change("A=1", "A", "'\"`"), /aspas/);
  assert.equal(writeEnv([...parseEnv("A=1"), { id: 9, name: "B", value: "2" }]), "A=1\nB=2\n");
  assert.equal(writeEnv([...parseEnv("A=1\r\n"), { id: 9, name: "B", value: "2" }]), "A=1\r\nB=2\r\n");
});

test(".env: esconde o que parece senha", () => {
  for (const name of ["DB_PASSWORD", "JWT_SECRET", "API_KEY", "DATABASE_URL", "TOKEN"]) assert.ok(isSecret(name), name);
  for (const name of ["PORT", "NODE_ENV", "NEXT_PUBLIC_URL"]) assert.ok(!isSecret(name), name);
});

test("arquivos: caminhos do Linux e do Windows", () => {
  assert.deepEqual(crumbsOf("/srv/loja").map((c) => c.path), ["/", "/srv", "/srv/loja"]);
  assert.deepEqual(crumbsOf("/").map((c) => c.path), ["/"]);
  assert.deepEqual(crumbsOf("C:\\apps\\loja").map((c) => c.path), ["C:\\", "C:\\apps", "C:\\apps\\loja"]);
  assert.deepEqual([joinPath("/", "a"), joinPath("/srv", "a"), joinPath("C:\\", "a"), joinPath("C:\\b", "a")], ["/a", "/srv/a", "C:\\a", "C:\\b\\a"]);
  assert.deepEqual([splitPath("/a"), splitPath("/srv/a"), splitPath("C:\\a")], [{ folder: "/", name: "a" }, { folder: "/srv", name: "a" }, { folder: "C:\\", name: "a" }]);
  assert.equal(fromEditor("a\nb", "x\r\ny"), "a\r\nb");
  assert.deepEqual([bytes(0), bytes(1023), bytes(1536), bytes(20 * 1024 * 1024)], ["0 B", "1023 B", "1,5 KB", "20 MB"]);
});

test("projeto novo: sugere a pasta ao lado dos outros", async () => {
  const { suggestFolder } = await import("../src/lib/projects.ts");
  const at = (...folders: string[]) => ({ projects: folders.map((folder) => ({ name: "x", folder })) });
  assert.equal(suggestFolder(at("/home/ana/x", "/srv/a", "/srv/b"), "loja"), "/srv/loja");
  assert.equal(suggestFolder(at("C:\\apps\\a"), "loja"), "C:\\apps\\loja");
  assert.equal(suggestFolder(at("/loja"), "site"), "/site");
  assert.equal(suggestFolder(at(), "loja"), "~/loja");
});

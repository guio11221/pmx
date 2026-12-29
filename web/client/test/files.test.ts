import assert from "node:assert/strict";
import { test } from "node:test";
import "./aliases.ts";

const { isSecret, isVar, parseEnv, writeEnv } = await import("../src/lib/env.ts");
const { crumbsIn, projectsIn } = await import("../src/lib/projectRoot.ts");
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
  assert.deepEqual(crumbsIn("/srv/loja/src", "/srv/loja").map((c) => [c.name, c.path]), [["loja", "/srv/loja"], ["src", "/srv/loja/src"]]);
  assert.deepEqual(crumbsIn("C:\\apps\\loja", "C:\\apps\\loja").map((c) => c.path), ["C:\\apps\\loja"]);
  assert.deepEqual(crumbsIn("/srv/loja", undefined), crumbsOf("/srv/loja"));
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

test("arquivos: ordena com as pastas antes", async () => {
  const { sortEntries } = await import("../src/lib/files.ts");
  const entry = (name: string, kind: "file" | "folder", bytes: number, changedAt: number) => ({ name, kind, bytes, changedAt });
  const all = [entry("b10", "file", 5, 1), entry("z", "folder", 0, 9), entry("b2", "file", 9, 3), entry("a", "folder", 4096, 2)];
  const names = (...order: Parameters<typeof sortEntries> extends [unknown, ...infer R] ? R : never) => sortEntries(all, ...order).map((e) => e.name).join(" ");
  assert.deepEqual([names(), names("name", true), names("bytes", true), names("changedAt", true)], ["a z b2 b10", "z a b10 b2", "a z b2 b10", "z a b2 b10"]);
});

test("arquivos: o tipo pelo nome e o recuo do texto", async () => {
  const { imageTypeOf, indentOf, kindOf } = await import("../src/lib/fileKinds.ts");
  assert.deepEqual([".env", ".eslintrc.js", "package.json", "main.ts", "Dockerfile", "a.PNG", "x.tar.gz", "LICENSE", "nada"].map(kindOf), ["config", "code", "config", "code", "config", "image", "archive", "text", "other"]);
  assert.deepEqual([imageTypeOf("a.PNG"), imageTypeOf("a.svg")], ["image/png", undefined]);
  assert.deepEqual([indentOf("a\n  b\n    c"), indentOf("a\n    b\n        c"), indentOf("a\n\tb"), indentOf("")], ["  ", "    ", "\t", "  "]);
});

test("arquivos: as abas e o que não foi salvo seguem o arquivo renomeado", async () => {
  const { drafts } = await import("../src/lib/files.ts");
  const { clearFiles, closeTab, dropTabs, fileId, hasTab, moveTabs, openTab, openTabs } = await import("../src/lib/openFiles.ts");
  for (const path of ["/srv/a/x.ts", "/srv/a/y.ts", "/srv/ab/z.ts", "/srv/a/x.ts"]) openTab("1", path);
  drafts.set(fileId("1", "/srv/a/x.ts"), { text: "novo", version: "v" });
  moveTabs("1", "/srv/a", "/srv/c");
  assert.deepEqual(openTabs("1"), ["/srv/c/x.ts", "/srv/c/y.ts", "/srv/ab/z.ts"]);
  assert.equal(drafts.get(fileId("1", "/srv/c/x.ts"))?.text, "novo");
  assert.ok(!drafts.has(fileId("1", "/srv/a/x.ts")) && hasTab(fileId("1", "/srv/c/x.ts")) && !hasTab(fileId("2", "/srv/c/x.ts")));
  assert.equal(closeTab("1", "/srv/c/y.ts"), "/srv/ab/z.ts");
  dropTabs("1", "/srv/c");
  assert.deepEqual([openTabs("1"), drafts.size], [["/srv/ab/z.ts"], 0]);
  assert.equal(closeTab("1", "/srv/ab/z.ts"), undefined);
  clearFiles();
});

test("arquivos: cada projeto tem a raiz e as abas dele", async () => {
  const { clearFiles, closeTab, openTab, openTabs } = await import("../src/lib/openFiles.ts");
  const app = (key: string, cwd: string) => ({ key, cwd });
  const machine = { repos: [{ root: "/srv/loja" }], apps: [app("loja/api", "/srv/loja/api"), app("loja/web", "/srv/loja/web"), app("site/site", "/srv/loja2")] } as unknown as Parameters<typeof projectsIn>[0];
  assert.deepEqual(projectsIn(machine), [{ root: "/srv/loja", apps: ["loja/api", "loja/web"] }, { root: "/srv/loja2", apps: ["site/site"] }]);
  for (const path of ["/srv/loja/a", "/srv/loja2/b", "/srv/loja/c"]) openTab("1", path);
  assert.deepEqual(openTabs("1", "/srv/loja"), ["/srv/loja/a", "/srv/loja/c"]);
  assert.equal(closeTab("1", "/srv/loja/a", "/srv/loja"), "/srv/loja/c", "a que fica é do mesmo projeto");
  assert.equal(closeTab("1", "/srv/loja/c", "/srv/loja"), undefined);
  assert.deepEqual(openTabs("1"), ["/srv/loja2/b"]);
  clearFiles();
});

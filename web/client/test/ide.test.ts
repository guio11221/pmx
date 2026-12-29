import assert from "node:assert/strict";
import { test } from "node:test";
import "./aliases.ts";

const { definesWord, marksOf, packagesIn, replaceIn, scriptsIn } = await import("../src/lib/codeSearch.ts");

test("IDE: separa quem define um nome de quem só o usa", () => {
  for (const line of [
    "export async function abrir(id: string) {", "function abrir() {}", "class abrir extends Base {", "export const abrir = (x) => x;", "  let abrir;", "export type abrir = string;", "def abrir(self):", "    async def abrir(self):",
    "  abrir(id: string): void {", "  private async abrir<T>(id: T): Promise<void> {", "  public function abrir($id)", "func (l *Loja) abrir() error {", "pub fn abrir(x: i32) -> i32 {", "  abrir: (x) => x,", "  readonly abrir = async (x: string): Promise<void> => {",
    "CREATE TABLE IF NOT EXISTS public.abrir (", "    public void abrir(String x) {",
  ]) assert.ok(definesWord(line, "abrir"), line);
  for (const line of ["  abrir(id);", "  if (abrir(x)) {", "  return abrir(x) {", "import { abrir } from './a';", "  await abrir(() => {", "const x = abrir(1);", "function reabrir() {", "const abrirTudo = 1;", "// abrir", "  this.abrir(x);", "  { nome: abrir }"]) assert.ok(!definesWord(line, "abrir"), line);
  assert.ok(definesWord("const $lista = 1", "$lista"));
});

test("IDE: troca do mesmo jeito que a busca acha", () => {
  const options = { query: "a.b", matchCase: false, wholeWord: false };
  assert.deepEqual(replaceIn("A.b axb a.b\r\n", options, "$1$&"), { text: "$1$& axb $1$&\r\n", count: 2 });
  assert.deepEqual(replaceIn("A.b a.b", { ...options, matchCase: true }, "x"), { text: "A.b x", count: 1 });
  assert.deepEqual(replaceIn("cor cores acor cor_", { query: "cor", matchCase: true, wholeWord: true }, "tom"), { text: "tom cores acor cor_", count: 1 });
  assert.deepEqual(replaceIn("ação ações", { query: "AÇÃO", matchCase: false, wholeWord: true }, "x"), { text: "x ações", count: 1 });
});

test("IDE: marca os arquivos mudados e as pastas em volta", () => {
  const marks = marksOf("C:\\loja", [{ path: "src/a/b.ts", state: "new" }, { path: "src/c.ts", state: "conflict" }, { path: "d.ts", state: "deleted" }]);
  assert.deepEqual([...marks], [["C:\\loja\\src\\a\\b.ts", "new"], ["C:\\loja\\src\\a", "changed"], ["C:\\loja\\src", "conflict"], ["C:\\loja\\src\\c.ts", "conflict"], ["C:\\loja\\d.ts", "deleted"]]);
  assert.deepEqual([...marksOf("/", [{ path: "a", state: "new" }])], [["/a", "new"]]);
});

test("IDE: acha os scripts e o gerenciador de cada pasta", () => {
  assert.deepEqual(packagesIn(["package.json", "pnpm-lock.yaml", "web\\package.json", "api/package.json", "api/yarn.lock", "a/b/c/d/package.json", "meu-package.json"]),
    [{ file: "package.json", folder: "", manager: "pnpm" }, { file: "web/package.json", folder: "web", manager: "pnpm" }, { file: "api/package.json", folder: "api", manager: "yarn" }]);
  assert.deepEqual(scriptsIn('{"scripts":{"build":"tsc","test:e2e":"x","a; rm -rf /":"x","-g":"x","n":1}}'), [{ name: "build", command: "tsc" }, { name: "test:e2e", command: "x" }]);
  assert.deepEqual([scriptsIn("{"), scriptsIn("{}")], [[], []]);
});

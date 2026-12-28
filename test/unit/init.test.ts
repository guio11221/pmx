import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test, type TestContext } from "node:test";
import { ProjectDetector } from "../../src/cli/init/ProjectDetector.ts";
import { buildProjectFile } from "../../src/cli/init/projectFile.ts";
import { parseApps } from "../../src/config/parseApps.ts";

/** Cria uma pasta "Minha Loja" com os arquivos dados e devolve o que o init acha nela. */
function detect(t: TestContext, files: Record<string, string>) {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "pmx-init-"));
  t.after(() => fs.rmSync(temp, { recursive: true }));
  const root = path.join(temp, "Minha Loja");
  fs.mkdirSync(root);
  for (const [name, content] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, name)), { recursive: true });
    fs.writeFileSync(path.join(root, name), content);
  }
  return new ProjectDetector(root).detect().map(({ name, app }) => ({ name, ...app }));
}
const scripts = (s: Record<string, string>) => JSON.stringify({ scripts: s });

test("node: escolhe o script de dev, o gerenciador e a porta", (t) => {
  const nest = detect(t, { "package.json": scripts({ start: "nest start", "start:dev": "nest start --watch" }), ".env": "SENHA=x\nPORT=3333 # api\n" });
  assert.deepEqual(nest, [{ name: "minha-loja", command: "npm run start:dev", port: 3333 }]);
  const vite = detect(t, { "package.json": scripts({ dev: "vite --port 4000" }), "pnpm-lock.yaml": "", ".env": "PORT=1" });
  assert.deepEqual(vite, [{ name: "minha-loja", command: "pnpm run dev", port: 4000 }]);
  const semPorta = detect(t, { "package.json": scripts({ dev: "next dev" }), ".env": "DB_PORT=5432\n#PORT=9\n" });
  assert.equal(semPorta[0]!.port, undefined);
});

const win = process.platform === "win32";
test("python: prefere o ambiente virtual", (t) => {
  assert.equal(detect(t, { "manage.py": "" })[0]!.command, `${win ? "python" : "python3"} manage.py runserver`);
  assert.equal(detect(t, { "main.py": "", [win ? ".venv/Scripts/python.exe" : ".venv/bin/python"]: "" })[0]!.command, win ? ".venv\\Scripts\\python.exe main.py" : ".venv/bin/python main.py");
});

test("monorepo: procura nas subpastas, com o gerenciador da raiz e nomes únicos", (t) => {
  const found = detect(t, {
    "yarn.lock": "",
    "package.json": scripts({ lint: "eslint" }),
    "api/package.json": scripts({ dev: "x" }),
    "apps/api/package.json": scripts({ dev: "x" }),
    "apps/web/package.json": scripts({ dev: "x" }),
    "packages/lib/package.json": scripts({ build: "x" }),
    "node_modules/lixo/package.json": scripts({ dev: "x" }),
    ".oculta/package.json": scripts({ dev: "x" }),
  });
  assert.deepEqual(found.map((a) => [a.name, a.command, a.cwd]), [
    ["api", "yarn run dev", "api"],
    ["api-2", "yarn run dev", "apps/api"],
    ["web", "yarn run dev", "apps/web"],
  ]);
});

test("não inventa quando não reconhece, nem falha com package.json quebrado", (t) => {
  assert.deepEqual(detect(t, { "leia.txt": "" }), []);
  assert.deepEqual(detect(t, { "package.json": "{ quebrado" }), []);
});

test("arquivo gerado: mostra todos os controles do esquema, e os desligados são aceitos", () => {
  const file = JSON.parse(JSON.stringify(buildProjectFile("loja", new Map([["api", { command: "x" }]]))));
  const schema = JSON.parse(fs.readFileSync("schema/pmx.schema.json", "utf8"));
  const fields = schema.properties.apps.additionalProperties.properties;
  assert.deepEqual(Object.keys(file.apps.api), Object.keys(fields));
  assert.deepEqual(parseApps(file.apps, "x").get("api"), { command: "x", cwd: ".", autorestart: true, metrics: true, env: {} });
});

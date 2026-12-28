import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { IdRegistry } from "../../src/config/IdRegistry.ts";
import { nameFromFolder } from "../../src/config/names.ts";
import { parseApps } from "../../src/config/parseApps.ts";
import { ProjectRepository } from "../../src/config/ProjectRepository.ts";
import { TargetResolver } from "../../src/config/TargetResolver.ts";
import type { Project } from "../../src/config/types.ts";

const ROOT = path.resolve("/projetos");
const project = (name: string, ...apps: string[]): Project =>
  ({ name, path: path.join(ROOT, name), fromFile: false, apps: new Map(apps.map((a) => [a, { command: "x" }])) });

test("nomes: gera a partir da pasta e recusa os inseguros", () => {
  assert.equal(nameFromFolder("Minha Aplicação!"), "minha-aplicacao");
  assert.throws(() => parseApps({ "../api": { command: "a" } }, "x"), /Nome inválido/);
  assert.throws(() => parseApps({ all: { command: "a" } }, "x"), /reservado/);
});

test("apps: explica o que está errado", () => {
  assert.throws(() => parseApps({ api: {} }, "x"), /command/);
  assert.throws(() => parseApps({ api: { command: "a", port: 0 } }, "x"), /port/);
  assert.throws(() => parseApps({ api: { command: "a", env: { A: 1 } } }, "x"), /env/);
});

test("alvos: por pasta, nome, id e all", () => {
  const ids = new Map([["loja/api", 0], ["loja/front", 3], ["blog/api", 4]]);
  const resolver = new TargetResolver([project("loja", "api", "front"), project("blog", "api"), project("2024", "web")], ids);
  const at = (cwd: string, ...targets: string[]) => resolver.resolve({ cwd, targets });
  assert.deepEqual(at(path.join(ROOT, "loja", "src")), ["loja/api", "loja/front"]);
  assert.deepEqual(at(path.join(ROOT, "loja"), "api"), ["loja/api"]);
  assert.deepEqual(at(ROOT, "FRONT"), ["loja/front"]);
  assert.deepEqual(at(ROOT, "3", "blog", "loja/front"), ["loja/front", "blog/api"]);
  assert.deepEqual(at(ROOT, "2024"), ["2024/web"]);
  assert.equal(at(ROOT, "all").length, 4);
  assert.throws(() => at(ROOT, "1"), /não encontrado/);
  assert.throws(() => at(ROOT, "api"), /mais de um projeto.*id 0.*id 4/);
  assert.throws(() => at(path.join(ROOT, "loja-antiga")), /Nenhum projeto/);
});

test("ids: crescem a partir de 0, persistem e não são reaproveitados", (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "pmx-ids-"));
  t.after(() => fs.rmSync(root, { recursive: true }));
  const open = () => new IdRegistry(path.join(root, "ids.json"));
  open().assign(["a/x", "a/y"]);
  open().release(["a/y"]);
  assert.deepEqual([...open().assign(["a/x", "b/z", "a/y"])], [["a/x", 0], ["b/z", 2], ["a/y", 3]]);
});

test("cadastro: um pmx.json quebrado não afeta os outros projetos", (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "pmx-cfg-"));
  t.after(() => fs.rmSync(root, { recursive: true }));
  const a = path.join(root, "a");
  const b = path.join(root, "b");
  fs.mkdirSync(a);
  fs.mkdirSync(b);
  const projects = new ProjectRepository(path.join(root, "config.json"));
  fs.writeFileSync(path.join(a, "pmx.json"), `{"apps":{"web":{"command":"x"}}}`);
  projects.registerProjectFile(a);
  fs.writeFileSync(path.join(a, "pmx.json"), "{ quebrado");

  assert.equal(projects.addApp({ cwd: b, name: "api", app: { command: "y" } }), "b/api");
  assert.match(projects.list().find((p) => p.name === "a")!.error!, /JSON inválido/);
  assert.equal(projects.getApp("b/api").cwd, b);
  assert.throws(() => projects.getApp("a/web"), /JSON inválido/);
});

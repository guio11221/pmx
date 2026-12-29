import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import type { AppConfig } from "../../src/config/types.ts";

const root = fs.mkdtempSync(path.join(os.tmpdir(), "pmx-bancos-"));
process.env.PMX_HOME = path.join(root, "home");
const { connectionsIn, findDatabases, idOf } = await import("../../src/agent/databases/findDatabases.ts");
const { BackupFiles } = await import("../../src/agent/databases/BackupFiles.ts");
const { lastTime } = await import("../../src/agent/databases/Databases.ts");
const { explain, pickTools } = await import("../../src/agent/databases/tools.ts");
after(() => fs.rmSync(root, { recursive: true, force: true }));

test("bancos: lê o endereço inteiro ou em partes", () => {
  assert.deepEqual(connectionsIn({ DATABASE_URL: "postgresql://ana:s%40nha@db.loja:6543/loja?schema=public&sslmode=no-verify" }), [{ host: "db.loja", port: 6543, name: "loja", user: "ana", password: "s@nha", ssl: "require" }]);
  assert.deepEqual(connectionsIn({ DB_HOST: "localhost", DB_PORT: "5432", DB_USERNAME: "ana", DB_PASSWORD: "x", DB_DATABASE: "loja" }), [{ host: "localhost", port: 5432, name: "loja", user: "ana", password: "x" }]);
  assert.equal(connectionsIn({ SENHA: "abc", URL: "postgres://ana:${SENHA}@h/loja" })[0]!.password, "abc");
  assert.deepEqual(connectionsIn({
    A: "mysql://a:b@h/x", B: "postgres://sem-banco", SHADOW_DATABASE_URL: "postgres://a:b@h/sombra",
    DB_CONNECTION: "mysql", DB_HOST: "h", DB_PORT: "3306", DB_DATABASE: "x", DB_USERNAME: "a",
  }), []);
  assert.deepEqual(connectionsIn({ DB_HOST: "h", DB_NAME: "x", DB_USER: "a" }), [], "sem pista, pode ser de outro banco");
  const at = (host: string) => ({ host, port: 5432, name: "a", user: "", password: "" });
  assert.equal(idOf(at("127.0.0.1")), idOf(at("localhost")));
});

test("bancos: junta os apps que usam o mesmo, e ignora os exemplos", () => {
  const folder = path.join(root, "loja");
  for (const app of ["api", "web"]) fs.mkdirSync(path.join(folder, app), { recursive: true });
  fs.writeFileSync(path.join(folder, "api", ".env"), "DATABASE_URL=postgres://a:b@localhost/loja\n");
  fs.writeFileSync(path.join(folder, "web", ".env.production"), 'DB="postgres://a:b@127.0.0.1:5432/loja"\n');
  fs.writeFileSync(path.join(folder, "web", ".env.example"), "DB=postgres://a:b@localhost/exemplo\n");
  const apps = new Map([["api", { command: "x", cwd: "api" }], ["web", { command: "x", cwd: "web" }]] as Array<[string, AppConfig]>);
  const found = findDatabases([{ name: "loja", path: folder, apps } as Parameters<typeof findDatabases>[0][number]]);
  assert.deepEqual(found.map(({ name, apps }) => ({ name, apps })), [{ name: "loja", apps: ["loja/api", "loja/web"] }]);
});

test("backups: o rodízio só apaga os automáticos e os de antes de restaurar", async () => {
  const files = new BackupFiles(path.join(root, "backups"));
  fs.mkdirSync(files.folder);
  for (let i = 0; i < 5; i++) for (const kind of ["auto", "manual", "before"]) fs.writeFileSync(path.join(files.folder, `${1_700_000_000_000 + i}-${kind}.dump`), "x");
  files.rotate(2, path.join(files.folder, "1700000000000-before.dump"));
  const kept = (kind: string) => files.list().filter((b) => b.kind === kind).map((b) => b.at % 10);
  assert.deepEqual([kept("auto"), kept("manual"), kept("before")], [[4, 3], [4, 3, 2, 1, 0], [4, 3, 2, 0]]);
  assert.throws(() => files.find("../config.json"), /não está mais/);
  await assert.rejects(files.add("auto", async (file) => { fs.writeFileSync(file, "meio"); throw new Error("caiu"); }), /caiu/);
  assert.equal(files.list().length, 11, "um backup pela metade não fica");
  assert.equal(files.partBytes, 0);
});

test("backups: o horário é o do relógio da máquina", () => {
  const at = (day: number, hour: number) => new Date(2026, 5, day, hour).getTime();
  assert.equal(lastTime("03:00", at(10, 9)), at(10, 3));
  assert.equal(lastTime("03:00", at(10, 2)), at(9, 3));
  assert.equal(lastTime("03:00", at(10, 3)), at(10, 3));
});

test("bancos: escolhe a versão certa dos programas e esconde a senha", () => {
  const tools = [14, 16, 18].map((major) => ({ major, folder: "" }));
  assert.equal(pickTools(tools, 15).major, 16);
  assert.throws(() => pickTools(tools, 19), /postgresql-client-19/);
  const db = { host: "h", port: 1, name: "n", user: "u", password: "segredo" };
  assert.equal(explain("ERROR: algo com segredo", db), "ERROR: algo com …");
  assert.match(explain('FATAL:  password authentication failed for user "u"', db), /recusou a senha de u/);
});

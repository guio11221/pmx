import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { after, before, describe, test } from "node:test";
import type { DatabaseOverview, DatabaseRequest, LinkDatabase } from "../../src/shared/link.ts";
import { until } from "./Sandbox.ts";

const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), "pmx-pg-")));
process.env.PMX_HOME = path.join(root, "home");
const { Databases } = await import("../../src/agent/databases/Databases.ts");
const { findTools } = await import("../../src/agent/databases/tools.ts");

const exe = process.platform === "win32" ? ".exe" : "";
const tools = await findTools().catch(() => []);
const bin = tools.findLast(({ folder }) => fs.existsSync(path.join(folder, `initdb${exe}`)))?.folder;
// O PostgreSQL se recusa a rodar como root.
const skip = !bin ? "precisa do PostgreSQL instalado" : process.getuid?.() === 0 ? "não roda como root" : false;

/** Um PostgreSQL só deste teste, com um usuário comum, como o dos apps costuma ser. */
describe("bancos de dados", { skip }, () => {
  const project = path.join(root, "loja");
  const calls: string[] = [];
  let port = 0;
  let server: ReturnType<typeof spawn>;
  let databases: InstanceType<typeof Databases>;
  const sql = (text: string, user = "ana", database = "loja") => execFileSync(path.join(bin!, `psql${exe}`), ["-X", "-q", "-A", "-t", "-w", "-v", "ON_ERROR_STOP=1", "-f", "-"], { input: text, encoding: "utf8", stdio: ["pipe", "pipe", "pipe"], env: { ...process.env, PGHOST: "127.0.0.1", PGPORT: String(port), PGUSER: user, PGDATABASE: database, PGPASSWORD: "segredo-da-ana", PGCLIENTENCODING: "UTF8" } }).trim();
  const loja = (): LinkDatabase => databases.read().find((db) => db.name === "loja")!;
  const ask = (request: object) => databases.handle({ id: loja().id, ...request } as DatabaseRequest);
  const run = async (request: object) => {
    await ask(request);
    await until("terminar", () => loja().job === undefined, 60_000);
    return loja().last!;
  };

  before(async () => {
    port = await new Promise((resolve) => { const s = net.createServer().listen(0, "127.0.0.1", () => { const { port } = s.address() as net.AddressInfo; s.close(() => resolve(port)); }); });
    const data = path.join(root, "dados");
    execFileSync(path.join(bin!, `initdb${exe}`), ["-D", data, "-U", "dono", "-A", "trust", "-E", "UTF8", "--locale=C", "--no-sync"], { stdio: "ignore" });
    server = spawn(path.join(bin!, `postgres${exe}`), ["-D", data, "-p", String(port), "-c", "listen_addresses=localhost", "-c", "unix_socket_directories=", "-c", "fsync=off", "-c", "shared_preload_libraries=pg_stat_statements"], { stdio: "ignore", windowsHide: true });
    await until("PostgreSQL", () => { try { return sql("SELECT 1", "dono", "postgres") === "1"; } catch { return false; } }, 40_000);
    sql("CREATE ROLE ana LOGIN PASSWORD 'segredo-da-ana';", "dono", "postgres");
    sql("CREATE DATABASE loja OWNER ana;", "dono", "postgres");
    sql("CREATE EXTENSION pgcrypto; COMMENT ON EXTENSION pgcrypto IS 'do administrador';", "dono");
    sql(`
      CREATE TYPE situacao AS ENUM ('aberto', 'pago');
      CREATE TYPE faixa AS RANGE (subtype = float8);
      CREATE DOMAIN email AS text CHECK (VALUE LIKE '%@%');
      CREATE TABLE cliente (id serial PRIMARY KEY, nome text NOT NULL, email email);
      CREATE TABLE pedido (id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, cliente_id int REFERENCES cliente, situacao situacao DEFAULT 'aberto', total numeric, dobro numeric GENERATED ALWAYS AS (total * 2) STORED);
      CREATE TABLE log (dia date, texto text) PARTITION BY RANGE (dia);
      CREATE TABLE log_2026 PARTITION OF log FOR VALUES FROM ('2026-01-01') TO ('2027-01-01');
      CREATE FUNCTION avisa() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RETURN NEW; END $$;
      CREATE TRIGGER avisa BEFORE INSERT ON pedido FOR EACH ROW EXECUTE FUNCTION avisa();
      CREATE AGGREGATE soma_tudo(int) (sfunc = int4pl, stype = int, initcond = '0');
      CREATE VIEW abertos AS SELECT * FROM pedido WHERE situacao = 'aberto';
      CREATE MATERIALIZED VIEW resumo AS SELECT count(*) AS n FROM pedido;
      CREATE SCHEMA vendas; CREATE TABLE vendas.meta (valor int); INSERT INTO vendas.meta VALUES (7);
      INSERT INTO cliente (nome, email) VALUES ('José Conceição', 'jose@loja.com'), ('Ana', 'ana@loja.com');
      INSERT INTO pedido (cliente_id, total) SELECT 1, n FROM generate_series(1, 5000) n;
      INSERT INTO log VALUES ('2026-05-05', 'oi'); SELECT lo_from_bytea(0, 'foto');`);
    fs.mkdirSync(project, { recursive: true });
    fs.mkdirSync(process.env.PMX_HOME!, { recursive: true });
    fs.writeFileSync(path.join(project, ".env"), `DATABASE_URL=postgresql://ana:segredo-da-ana@localhost:${port}/loja?schema=public\nVELHO=postgresql://ana:x@localhost:${port}/nao-existe\n`);
    fs.writeFileSync(path.join(process.env.PMX_HOME!, "config.json"), JSON.stringify({ projects: { loja: { path: project, apps: { api: { command: "x" }, parado: { command: "x" } } } } }));
    databases = new Databases({ act: async (method, keys) => { calls.push(`${method} ${keys}`); return []; }, running: () => ["loja/api"] }, () => {});
  });
  after(async () => {
    databases?.close();
    if (server) {
      const closed = new Promise((resolve) => server.once("exit", resolve));
      execFileSync(path.join(bin!, `pg_ctl${exe}`), ["-D", path.join(root, "dados"), "-m", "immediate", "-W", "stop"], { stdio: "ignore" });
      await closed;
    }
    fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  });

  test("mostra como o banco está, sem a senha", async () => {
    await until("tamanho", () => loja().bytes !== undefined);
    assert.deepEqual(loja().apps, ["loja/api", "loja/parado"]);
    const { version, tables, tableCount, connections, slow, maxConnections } = JSON.parse((await ask({ type: "overview" })).output!) as DatabaseOverview;
    assert.equal(parseInt(version, 10), loja().major);
    assert.ok(tableCount >= 5 && maxConnections === 100 && !connections.length && slow === undefined, `${tableCount} tabelas`);
    assert.equal(tables[0]!.name, "pedido");
    await until("problema do outro", () => /não existe/.test(databases.read().find((db) => db.name === "nao-existe")?.problem ?? ""));
    assert.doesNotMatch(JSON.stringify(databases.read()), /segredo/);
  });

  test("consultas lentas: só as dos apps, sem as do backup e as do PMX", async () => {
    sql("CREATE EXTENSION pg_stat_statements;", "dono");
    sql("SELECT count(*) FROM pedido WHERE total > 5;");
    assert.equal((await run({ type: "backup" })).problem, undefined);
    const { slow } = JSON.parse((await ask({ type: "overview" })).output!) as DatabaseOverview;
    sql("DROP EXTENSION pg_stat_statements;", "dono");
    await ask({ type: "delete-backup", file: loja().backups[0]!.file });
    const queries = slow!.map((q) => q.query);
    assert.ok(queries.includes("SELECT count(*) FROM pedido WHERE total > $1"));
    assert.deepEqual(queries.filter((q) => /pg_|COPY|CREATE/.test(q)), []);
  });

  test("encerra uma consulta presa", async () => {
    const stuck = assert.rejects(new Promise((resolve, reject) => {
      const child = spawn(path.join(bin!, `psql${exe}`), ["-X", "-c", "SELECT pg_sleep(60)"], { env: { ...process.env, PGHOST: "127.0.0.1", PGPORT: String(port), PGUSER: "ana", PGDATABASE: "loja" }, stdio: "ignore" });
      child.on("exit", (code) => (code ? reject(new Error("parou")) : resolve(0)));
    }), /parou/);
    let found: DatabaseOverview["connections"][number] | undefined;
    await until("consulta", async () => (found = (JSON.parse((await ask({ type: "overview" })).output!) as DatabaseOverview).connections.find((c) => c.query?.includes("pg_sleep"))) !== undefined);
    await assert.rejects(ask({ type: "end-connection", pid: found!.pid, since: found!.since - 1 }), /já tinha terminado/);
    await ask({ type: "end-connection", pid: found!.pid, since: found!.since });
    await stuck;
  });

  test("restaura exatamente o que havia, e guarda o de antes", async () => {
    const state = () => sql(`SELECT (SELECT count(*) FROM pedido), (SELECT sum(dobro) FROM pedido), (SELECT string_agg(nome, ',' ORDER BY id) FROM cliente), (SELECT valor FROM vendas.meta), (SELECT count(*) FROM log), (SELECT count(*) FROM pg_largeobject_metadata), (SELECT count(*) FROM pg_class WHERE relnamespace = 'public'::regnamespace), (SELECT count(*) FROM pg_proc WHERE pronamespace = 'public'::regnamespace);`);
    const original = state();
    assert.equal((await run({ type: "backup" })).problem, undefined);
    const [backup] = loja().backups;
    assert.equal(backup!.kind, "manual");
    if (process.platform !== "win32") assert.equal(fs.statSync(path.join(loja().folder, backup!.file)).mode & 0o777, 0o600);
    sql("DELETE FROM pedido WHERE id > 10; UPDATE cliente SET nome = 'errado'; DROP SCHEMA vendas CASCADE; CREATE TABLE nova (id int REFERENCES cliente); CREATE SCHEMA extra; CREATE TABLE extra.t (id int);");
    const broken = sql("SELECT count(*) FROM pedido");
    assert.equal(broken, "10");
    calls.length = 0;
    assert.equal((await run({ type: "restore", file: backup!.file, stopApps: true })).problem, undefined);
    assert.equal(state(), original);
    assert.equal(sql("SELECT to_regclass('nova') IS NULL AND to_regnamespace('extra') IS NULL"), "t", "o que foi criado depois some");
    assert.equal(sql("INSERT INTO cliente (nome) VALUES ('nova') RETURNING id"), "3", "a sequência continua de onde estava");
    assert.deepEqual(calls, ["stop loja/api", "start loja/api"], "o que já estava parado continua parado");
    // O de antes de restaurar desfaz a restauração.
    const old = loja().backups.find((b) => b.kind === "before")!;
    assert.equal((await run({ type: "restore", file: old.file, stopApps: false })).problem, undefined);
    assert.equal(sql("SELECT count(*) FROM pedido"), "10");
  });

  test("se a restauração falha, o banco fica como estava", async () => {
    const good = loja().backups.find((b) => b.kind === "manual")!;
    const data = fs.readFileSync(path.join(loja().folder, good.file));
    const cut = "1700000000000-manual.dump";
    fs.writeFileSync(path.join(loja().folder, cut), data.subarray(0, Math.floor(data.length * 0.6)));
    const count = sql("SELECT count(*) FROM pedido");
    const last = await run({ type: "restore", file: cut, stopApps: true });
    assert.ok(last.problem, "um arquivo cortado não pode passar");
    assert.equal(sql("SELECT count(*) FROM pedido"), count);
    assert.equal(calls.at(-1), "start loja/api", "os apps voltam mesmo assim");
    await ask({ type: "delete-backup", file: cut });
    // Um objeto de outro dono: o usuário do app não pode apagá-lo.
    sql("CREATE TABLE do_dono (id int);", "dono");
    assert.match((await run({ type: "restore", file: good.file, stopApps: false })).problem!, /permissão/);
    assert.equal(sql("SELECT count(*) FROM pedido"), count);
    sql("DROP TABLE do_dono;", "dono");
  });

  test("faz o backup no horário, uma vez, e tenta de novo se falhar", async () => {
    const autos = () => loja().backups.filter((b) => b.kind === "auto").length;
    await ask({ type: "schedule", schedule: { time: "03:00", keep: 2 } });
    databases.checkSchedules();
    assert.equal(loja().job, undefined, "o horário de hoje já passou, ou ainda não chegou");
    const tomorrow = Date.now() + 25 * 60 * 60_000;
    for (let day = 0; day < 3; day++) {
      databases.checkSchedules(tomorrow + day * 24 * 60 * 60_000);
      await until("backup", () => loja().job === undefined, 30_000);
      databases.checkSchedules(tomorrow + day * 24 * 60 * 60_000 + 60_000);
      assert.equal(loja().job, undefined, "um por dia");
    }
    assert.equal(autos(), 2);
    const env = fs.readFileSync(path.join(project, ".env"), "utf8");
    // Pela rede local a senha não importa aqui, então o que falha é o usuário.
    fs.writeFileSync(path.join(project, ".env"), env.replace("ana:segredo-da-ana", "ninguem:x"));
    const later = tomorrow + 10 * 24 * 60 * 60_000;
    await ask({ type: "overview" }).catch(() => {});
    for (const [minutes, retrying] of [[0, true], [11, true], [22, undefined]] as const) {
      databases.checkSchedules(later + minutes * 60_000);
      await until("falha", () => loja().job === undefined, 30_000);
      assert.deepEqual([loja().last!.auto, loja().last!.retrying, typeof loja().last!.problem], [true, retrying, "string"]);
    }
    databases.checkSchedules(later + 60 * 60_000);
    assert.equal(loja().job, undefined, "não insiste para sempre");
    assert.equal(autos(), 2, "uma falha não apaga os que já existem");
    fs.writeFileSync(path.join(project, ".env"), env);
  });
});

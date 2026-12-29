import type { ChildProcess } from "node:child_process";
import fs from "node:fs";
import { Transform } from "node:stream";
import type { Connection } from "./findDatabases.ts";
import { explain, finish, open, query, type Tools } from "./tools.ts";

const USER_SCHEMA = "n.nspname !~ '^pg_' AND n.nspname <> 'information_schema'";
/** Nem de uma extensão nem, nas funções e nos tipos, um pedaço de outro objeto, que sai junto com ele. */
const notOfExtension = (catalog: string, oid: string, kinds = "'e', 'i'"): string => `NOT EXISTS (SELECT 1 FROM pg_depend x WHERE x.classid = '${catalog}'::regclass AND x.objid = ${oid} AND x.deptype IN (${kinds}))`;
/** Schemas que não dá para apagar inteiros, porque uma extensão mora neles. */
const KEPT_SCHEMA = "(n.nspname = 'public' OR EXISTS (SELECT 1 FROM pg_extension e WHERE e.extnamespace = n.oid) OR EXISTS (SELECT 1 FROM pg_depend x WHERE x.classid = 'pg_namespace'::regclass AND x.objid = n.oid AND x.deptype = 'e'))";
/** Um cabeçalho de dump cabe folgado aqui. */
const HEADER_BYTES = 64 * 1024;

/**
 * Esvazia o banco, menos as extensões, que muitas vezes só o administrador consegue recriar.
 * As listas são lidas antes de apagar, porque cada CASCADE leva outros objetos junto.
 */
const wipe = (major: number): string => `DO $pmx$
DECLARE command text; commands text[];
BEGIN
  SELECT array_agg(c) INTO commands FROM (
    SELECT format('DROP SCHEMA IF EXISTS %I CASCADE', n.nspname) AS c, 1 AS step FROM pg_namespace n WHERE ${USER_SCHEMA} AND NOT ${KEPT_SCHEMA}
    UNION ALL
    SELECT format('DROP %s IF EXISTS %I.%I CASCADE', CASE c.relkind WHEN 'v' THEN 'VIEW' WHEN 'm' THEN 'MATERIALIZED VIEW' WHEN 'f' THEN 'FOREIGN TABLE' WHEN 'S' THEN 'SEQUENCE' ELSE 'TABLE' END, n.nspname, c.relname),
      CASE c.relkind WHEN 'v' THEN 2 WHEN 'm' THEN 2 WHEN 'S' THEN 4 ELSE 3 END
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE ${USER_SCHEMA} AND ${KEPT_SCHEMA} AND c.relkind IN ('r', 'p', 'v', 'm', 'f', 'S') AND ${notOfExtension("pg_class", "c.oid", "'e'")}
    UNION ALL
    SELECT format('DROP ${major >= 11 ? "ROUTINE" : "FUNCTION"} IF EXISTS %s CASCADE', p.oid::regprocedure), 5
    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE ${USER_SCHEMA} AND ${KEPT_SCHEMA} AND ${notOfExtension("pg_proc", "p.oid")}
    UNION ALL
    SELECT format('DROP TYPE IF EXISTS %I.%I CASCADE', n.nspname, t.typname), 6
    FROM pg_type t JOIN pg_namespace n ON n.oid = t.typnamespace WHERE ${USER_SCHEMA} AND ${KEPT_SCHEMA} AND ${notOfExtension("pg_type", "t.oid")}
      AND (t.typtype IN ('e', 'd', 'r') OR (t.typtype = 'c' AND EXISTS (SELECT 1 FROM pg_class c WHERE c.oid = t.typrelid AND c.relkind = 'c')))
    ORDER BY step) s;
  FOREACH command IN ARRAY coalesce(commands, '{}') LOOP EXECUTE command; END LOOP;
  PERFORM lo_unlink(oid) FROM pg_largeobject_metadata;
END $pmx$;`;

/**
 * Troca tudo o que há no banco pelo que há no backup, em uma transação só: ou termina inteiro,
 * ou o banco continua como estava. `onChild` recebe o programa, para dar para interromper.
 */
export async function restore(tools: Tools, db: Connection, major: number, dump: string, onChild: (child: ChildProcess) => void): Promise<void> {
  const listed = await finish(open(tools, "pg_restore", ["--list", dump]));
  if (!listed.ok) throw new Error(`O arquivo do backup não pôde ser lido.\n${explain(listed.errors, db)}`);
  const kept = (await query(tools, db, `SELECT n.nspname FROM pg_namespace n WHERE ${USER_SCHEMA} AND ${KEPT_SCHEMA};`)).split("\n");
  const wanted = listed.stdout.split("\n").filter((line) => {
    const schema = /^\d+; \d+ \d+ SCHEMA - (\S+)/.exec(line)?.[1];
    // O comentário de uma extensão só o dono dela pode mudar. Um schema que ficou não pode ser criado de novo.
    return !/^\d+; \d+ \d+ COMMENT - EXTENSION /.test(line) && !(schema && kept.includes(schema));
  });
  const list = `${dump}.${process.pid}.lista`;
  fs.writeFileSync(list, wanted.join("\n"), { mode: 0o600 });
  try {
    const psql = open(tools, "psql", ["-X", "-q", "-w", "-v", "ON_ERROR_STOP=1", "-f", "-"], db);
    onChild(psql);
    const loaded = finish(psql, { keep: false });
    psql.stdout!.resume();
    psql.stdin!.write(`BEGIN;\nSET client_min_messages = warning;\nSET LOCAL lock_timeout = '20s';\nSET LOCAL search_path = '';\n${wipe(major)}\n`);
    const reader = open(tools, "pg_restore", ["--use-list", list, "--no-publications", "--no-subscriptions", "-f", "-", dump]);
    const read = finish(reader, { keep: false });
    const filter = olderServer(major);
    const passed = new Promise((resolve) => filter.on("end", resolve));
    // Se o psql parar antes, ninguém mais lê, e o pg_restore esperaria para sempre.
    void loaded.then(() => { reader.kill(); reader.stdout!.destroy(); });
    reader.stdout!.pipe(filter).pipe(psql.stdin!, { end: false });
    const result = await read;
    if (result.ok) await Promise.race([passed, loaded]);
    // O COMMIT só vai se o backup foi lido até o fim. Sem ele, o PostgreSQL desfaz tudo.
    if (result.ok) psql.stdin!.end("\nCOMMIT;\n");
    else psql.kill();
    const { ok, errors } = await loaded;
    if (!ok || !result.ok) throw new Error(explain(errors || result.errors, db));
  } finally {
    fs.rmSync(list, { force: true });
  }
}

/** Um pg_restore 17 ou mais novo escreve um ajuste que os bancos anteriores não conhecem. */
function olderServer(major: number): Transform {
  let header: Buffer | undefined = major < 17 ? Buffer.alloc(0) : undefined;
  const fix = (data: Buffer) => Buffer.from(data.toString("latin1").replace(/^SET transaction_timeout = 0;$/m, ""), "latin1");
  return new Transform({
    transform(chunk: Buffer, _, done) {
      if (!header) return done(null, chunk);
      header = Buffer.concat([header, chunk]);
      if (header.length < HEADER_BYTES) return done();
      const fixed = fix(header);
      header = undefined;
      done(null, fixed);
    },
    flush(done) {
      done(null, header && fix(header));
    },
  });
}

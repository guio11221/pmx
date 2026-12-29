import type { DatabaseOverview, SlowQuery } from "../../shared/link.ts";
import type { Connection } from "./findDatabases.ts";
import { findTools, query } from "./tools.ts";

const MAX_CONNECTIONS = 100;
const MAX_TABLES = 100;
const MAX_QUERIES = 25;
const MAX_SQL = 2000;

const ms = (time: string): string => `round(extract(epoch FROM ${time}) * 1000)::bigint`;

/** Só o que os apps consultam: nem comandos como o COPY, nem as tabelas do PostgreSQL, que o pg_dump e o PMX leem. */
const FROM_APPS = String.raw`query ~* '^\s*(/\*.*?\*/\s*)*(select|insert|update|delete|with|merge)' AND query !~* 'pg_catalog\.|select\s+pg_get|(from|join)\s+(only\s+)?(pg_catalog\.)?pg_|set_config|pg_database_size'`;

/** Tudo em uma consulta só, para os números serem do mesmo instante. */
const OVERVIEW = `SELECT json_build_object(
  'version', split_part(current_setting('server_version'), ' ', 1),
  'bytes', pg_database_size(current_database()),
  'startedAt', ${ms("pg_postmaster_start_time()")},
  'now', ${ms("clock_timestamp()")},
  'maxConnections', current_setting('max_connections')::int,
  'usedConnections', (SELECT count(*) FROM pg_stat_activity WHERE backend_type = 'client backend'),
  'cacheHit', (SELECT blks_hit::float8 / nullif(blks_hit + blks_read, 0) FROM pg_stat_database WHERE datname = current_database()),
  'connections', (SELECT coalesce(json_agg(c), '[]') FROM (
    SELECT pid, usename AS "user", left(application_name, 100) AS app, client_addr::text AS client, coalesce(state, '') AS state, ${ms("coalesce(query_start, backend_start)")} AS since,
      left(query, ${MAX_SQL}) AS query, wait_event_type = 'Lock' AS waiting
    FROM pg_stat_activity WHERE datname = current_database() AND backend_type = 'client backend' AND pid <> pg_backend_pid()
    ORDER BY state = 'idle', query_start LIMIT ${MAX_CONNECTIONS}) c),
  'tables', (SELECT coalesce(json_agg(t), '[]') FROM (
    SELECT schemaname AS schema, relname AS name, pg_total_relation_size(relid) AS bytes, n_live_tup AS rows, n_dead_tup AS dead
    FROM pg_stat_user_tables ORDER BY 3 DESC LIMIT ${MAX_TABLES}) t),
  'tableCount', (SELECT count(*) FROM pg_stat_user_tables),
  'statements', (SELECT quote_ident(n.nspname) FROM pg_extension e JOIN pg_namespace n ON n.oid = e.extnamespace WHERE e.extname = 'pg_stat_statements'));`;

export async function readOverview(db: Connection): Promise<DatabaseOverview> {
  const tools = await findTools();
  const { statements, ...overview } = JSON.parse(await query(tools.at(-1)!, db, OVERVIEW)) as Omit<DatabaseOverview, "slow"> & { statements: string | null };
  if (!statements) return overview;
  const suffix = parseInt(overview.version, 10) >= 13 ? "_exec" : "";
  const slow = `SELECT coalesce(json_agg(s), '[]') FROM (
    SELECT left(query, ${MAX_SQL}) AS query, calls, total${suffix}_time AS "totalMs", mean${suffix}_time AS "meanMs", rows
    FROM ${statements}.pg_stat_statements WHERE dbid = (SELECT oid FROM pg_database WHERE datname = current_database()) AND ${FROM_APPS}
    ORDER BY 3 DESC LIMIT ${MAX_QUERIES}) s;`;
  // Criada, mas fora do shared_preload_libraries, ela só dá erro.
  return { ...overview, slow: await query(tools.at(-1)!, db, slow).then((text) => JSON.parse(text) as SlowQuery[], () => undefined) };
}

/** Para uma consulta em andamento ou derruba uma conexão parada. `since`: o número do processo pode já ser de outra. */
export async function endConnection(db: Connection, pid: number, since: number): Promise<void> {
  const ended = await query((await findTools()).at(-1)!, db, `SELECT CASE WHEN state = 'active' THEN pg_cancel_backend(pid) ELSE pg_terminate_backend(pid) END
    FROM pg_stat_activity WHERE pid = ${Math.trunc(pid)} AND datname = current_database() AND ${ms("coalesce(query_start, backend_start)")} = ${Math.trunc(since)};`);
  if (ended !== "t") throw new Error("Esta consulta já tinha terminado.");
}

export async function readSize(db: Connection): Promise<{ bytes: number; major: number }> {
  const said = await query((await findTools()).at(-1)!, db, "SELECT current_setting('server_version_num')::int / 10000, pg_database_size(current_database());");
  const [major, bytes] = said.split("|").map(Number) as [number, number];
  return { major, bytes };
}

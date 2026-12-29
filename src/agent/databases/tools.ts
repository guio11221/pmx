import { spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { isWindows } from "../../system/platform.ts";
import type { Connection } from "./findDatabases.ts";

export type Tool = "psql" | "pg_dump" | "pg_restore";

/** Os programas do PostgreSQL de uma versão. */
export interface Tools {
  major: number;
  folder: string;
}

const MAX_STDOUT = 8 * 1024 * 1024;
const MAX_ERRORS = 8000;
const CONNECT_SECONDS = "10";
const MISSING = "Faltam os programas do PostgreSQL neste servidor (psql, pg_dump e pg_restore). No Ubuntu e no Debian: sudo apt install postgresql-client";
const file = (folder: string, tool: Tool): string => path.join(folder, isWindows ? `${tool}.exe` : tool);

let known: Tools[] = [];

/** As versões instaladas, da mais antiga para a mais nova. */
export async function findTools(): Promise<Tools[]> {
  if (known.length && known.every(({ folder }) => fs.existsSync(file(folder, "pg_dump")))) return known;
  const parents = isWindows ? [path.join(process.env.ProgramFiles ?? "C:\\Program Files", "PostgreSQL")] : ["/usr/lib/postgresql", "/usr"];
  const versions = parents.flatMap((parent) => namesIn(parent).filter((name) => /^(pgsql-)?\d+$/.test(name)).map((name) => path.join(parent, name, "bin")));
  let found = await versionsOf(versions);
  // No Debian, o que está no PATH é só um atalho que escolhe a versão por conta própria.
  if (!found.length) found = await versionsOf((process.env.PATH ?? process.env.Path ?? "").split(path.delimiter).filter(Boolean));
  if (!found.length) throw new Error(MISSING);
  return (known = found.sort((a, b) => a.major - b.major));
}

/** A mesma versão do banco ou, sem ela, a seguinte: um pg_dump mais antigo se recusa. */
export function pickTools(tools: Tools[], major: number): Tools {
  const fit = tools.find((t) => t.major >= major);
  if (!fit) throw new Error(`O banco é PostgreSQL ${major}, e os programas deste servidor são da versão ${tools.at(-1)!.major}. Instale os da ${major}, como o pacote postgresql-client-${major}.`);
  return fit;
}

async function versionsOf(folders: string[]): Promise<Tools[]> {
  const complete = [...new Set(folders)].filter((folder) => (["psql", "pg_dump", "pg_restore"] as const).every((tool) => fs.existsSync(file(folder, tool))));
  const found = await Promise.all(complete.map(async (folder) => {
    const { stdout } = await finish(spawn(file(folder, "pg_dump"), ["--version"], { windowsHide: true }));
    const major = Number(/(\d+)(\.|devel|beta|rc|\s|$)/.exec(stdout.replace(/^\D+/, ""))?.[1]);
    return major ? [{ major, folder }] : [];
  }));
  return found.flat();
}

function namesIn(folder: string): string[] {
  try {
    return fs.readdirSync(folder);
  } catch {
    return [];
  }
}

/** Abre um dos programas já ligado ao banco. A senha vai pelo ambiente, porque os argumentos aparecem na lista de processos. */
export function open(tools: Tools, tool: Tool, args: string[], db?: Connection): ChildProcess {
  // As variáveis PG* de quem abriu o PMX levariam a outro banco.
  const env: NodeJS.ProcessEnv = Object.fromEntries(Object.entries(process.env).filter(([name]) => !/^PG[A-Z]/i.test(name)));
  Object.assign(env, { LC_ALL: "C", LANGUAGE: "en", PGCLIENTENCODING: "UTF8" });
  if (db) Object.assign(env, { PGHOST: db.host, PGPORT: String(db.port), PGDATABASE: db.name, PGUSER: db.user, PGPASSWORD: db.password, PGCONNECT_TIMEOUT: CONNECT_SECONDS, PGAPPNAME: "pmx" }, db.ssl && { PGSSLMODE: db.ssl });
  return spawn(file(tools.folder, tool), args, { env, windowsHide: true, stdio: "pipe" });
}

export interface Finished {
  ok: boolean;
  stdout: string;
  errors: string;
}

/** Espera terminar. Quem quiser a saída direto, como a restauração, usa `keep` falso. */
export function finish(child: ChildProcess, { keep = true, timeoutMs }: { keep?: boolean; timeoutMs?: number } = {}): Promise<Finished> {
  return new Promise((resolve) => {
    let [stdout, errors] = ["", ""];
    const timer = timeoutMs && setTimeout(() => { errors += "\nPassou do tempo limite."; child.kill(); }, timeoutMs);
    const end = (ok: boolean) => {
      if (timer) clearTimeout(timer);
      resolve({ ok, stdout, errors: errors.trim() });
    };
    if (keep) child.stdout!.setEncoding("utf8").on("data", (text: string) => { if (stdout.length < MAX_STDOUT) stdout += text; });
    child.stderr!.setEncoding("utf8").on("data", (text: string) => { errors = (errors + text).slice(-MAX_ERRORS); });
    child.stdin!.on("error", () => {}); // O programa fechou antes de ler tudo: o motivo vem no código de saída.
    child.on("error", (e) => { errors += e.message; end(false); });
    child.on("close", (code) => end(code === 0));
  });
}

/** Roda um SQL e devolve o que ele escreveu, sem enfeites. */
export async function query(tools: Tools, db: Connection, sql: string): Promise<string> {
  const child = open(tools, "psql", ["-X", "-q", "-A", "-t", "-w", "-v", "ON_ERROR_STOP=1", "-f", "-"], db);
  const done = finish(child, { timeoutMs: 40_000 });
  child.stdin!.end(`SET statement_timeout = '15s';\n${sql}\n`);
  const { ok, stdout, errors } = await done;
  if (!ok) throw new Error(explain(errors, db));
  return stdout.trim();
}

/** O que houve, para quem não conhece as mensagens do PostgreSQL. */
export function explain(errors: string, { host, port, name, user, password }: Connection): string {
  const place = `${host}:${port}`;
  if (/password authentication failed|autentica\S+ do tipo senha falhou|no password supplied/i.test(errors)) return `O PostgreSQL recusou a senha de ${user}. Confira o endereço do banco no .env.`;
  if (/could not translate host name/i.test(errors)) return `Este servidor não encontra ${host}. Um nome que só existe dentro do Docker não funciona fora dele.`;
  if (/connection refused|timeout expired|connection timed out|no such file or directory.*socket|is the server running/is.test(errors)) return `O PostgreSQL não respondeu em ${place}. Ele pode estar desligado.`;
  if (/database ".*" does not exist/i.test(errors)) return `O banco ${name} não existe em ${place}.`;
  if (/lock timeout|canceling statement due to lock/i.test(errors)) return "Outra conexão está usando as tabelas. Pare os apps que usam este banco e tente de novo.";
  if (/no space left/i.test(errors)) return "O disco do servidor está cheio.";
  const said = (password ? errors.replaceAll(password, "…") : errors).split("\n").filter((line) => /error|fatal|erro|must|denied/i.test(line)).slice(0, 3).join("\n") || errors.slice(-500) || "O programa do PostgreSQL parou sem dizer o motivo.";
  return /must be owner|permission denied/i.test(errors) ? `O usuário ${user} não tem permissão para isto no banco.\n${said}` : said;
}

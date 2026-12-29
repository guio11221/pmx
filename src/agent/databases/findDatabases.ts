import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { parseEnv } from "node:util";
import type { Project } from "../../config/types.ts";

/** Como entrar em um banco. A senha nunca sai desta máquina. */
export interface Connection {
  host: string;
  port: number;
  name: string;
  user: string;
  password: string;
  ssl?: string;
}

export interface FoundDatabase extends Connection {
  id: string;
  /** Os apps que leem o arquivo onde ele está. */
  apps: string[];
  /** Onde o endereço está escrito. */
  file: string;
}

const LOCAL = ["localhost", "127.0.0.1", "::1", "[::1]"];
const SSL_MODES = ["disable", "allow", "prefer", "require", "verify-ca", "verify-full"];
/** Exemplos e testes não são o banco do app. */
const ENV_FILE = /^\.env(\.(?!.*(example|sample|template|exemplo|test)).+)?$/i;

/** Os bancos PostgreSQL que os apps cadastrados usam, lidos do .env e do pmx.json deles. */
export function findDatabases(projects: Project[]): FoundDatabase[] {
  const found = new Map<string, FoundDatabase>();
  const add = (env: Record<string, string | undefined>, apps: string[], file: string) => {
    for (const connection of connectionsIn(env)) {
      const id = idOf(connection);
      const known = found.get(id);
      if (known) known.apps = [...new Set([...known.apps, ...apps])];
      else found.set(id, { ...connection, id, apps, file });
    }
  };
  for (const project of projects) {
    const apps = [...project.apps].map(([name, app]) => ({ key: `${project.name}/${name}`, folder: path.resolve(project.path, app.cwd ?? "."), env: app.env }));
    for (const { key, env } of apps) if (env) add(env, [key], path.join(project.path, "pmx.json"));
    for (const folder of new Set([...apps.map((app) => app.folder), project.path])) {
      // Um .env na raiz costuma valer para todos os apps do projeto.
      const users = folder === project.path ? apps : apps.filter((app) => app.folder === folder);
      for (const file of envFiles(folder)) add(readEnv(file), users.map((app) => app.key), file);
    }
  }
  return [...found.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/** O mesmo banco, escrito de duas formas, é um só. */
export function idOf({ host, port, name }: Connection): string {
  return createHash("sha256").update(`${LOCAL.includes(host) ? "localhost" : host.toLowerCase()}:${port}/${name}`).digest("hex").slice(0, 16);
}

/** Um endereço em uma variável só, ou em partes, como DB_HOST e DB_NAME. */
export function connectionsIn(raw: Record<string, string | undefined>): Connection[] {
  const env = Object.fromEntries(Object.entries(raw).map(([name, value]) => [name, value?.replace(/\$\{(\w+)\}/g, (all, other: string) => raw[other] ?? all)]));
  const urls = Object.entries(env).flatMap(([name, value]) => (value && !/shadow/i.test(name) ? fromUrl(value) ?? [] : []));
  return [...urls, ...["DB_", "DATABASE_", "POSTGRES_", "PG"].flatMap((prefix) => fromParts(env, prefix) ?? [])];
}

function fromUrl(value: string): Connection | undefined {
  if (!/^postgres(ql)?:\/\//i.test(value)) return undefined;
  try {
    const url = new URL(value.trim());
    const name = decodeURIComponent(url.pathname.slice(1));
    const ssl = url.searchParams.get("sslmode") ?? undefined;
    if (!name) return undefined;
    return {
      name,
      host: url.searchParams.get("host") || url.hostname || "localhost",
      port: Number(url.port) || 5432,
      user: decodeURIComponent(url.username) || os.userInfo().username,
      password: decodeURIComponent(url.password),
      // "no-verify" só existe no Node.
      ssl: ssl === "no-verify" ? "require" : SSL_MODES.find((mode) => mode === ssl),
    };
  } catch {
    return undefined; // Um endereço que nem o app conseguiria ler.
  }
}

function fromParts(env: Record<string, string | undefined>, prefix: string): Connection | undefined {
  const read = (...names: string[]) => names.map((name) => env[prefix + name]).find(Boolean);
  const [host, name, user] = [read("HOST"), read("NAME", "DATABASE", "DB"), read("USER", "USERNAME")];
  const port = Number(read("PORT")) || 5432;
  const kind = env[`${prefix}CONNECTION`] ?? env[`${prefix}TYPE`] ?? env[`${prefix}DIALECT`] ?? env[`${prefix}CLIENT`];
  // Sem dizer qual é, a porta padrão dos outros bancos os denuncia.
  if (!host || !name || !user || (kind ? !/^(postgres|pg)/i.test(kind) : [3306, 1433, 1521, 27017].includes(port))) return undefined;
  // DB_* sozinho pode ser de qualquer banco: precisa de uma pista.
  if (!kind && prefix.startsWith("D") && read("PORT") === undefined) return undefined;
  return { host, port, name, user, password: read("PASSWORD", "PASS") ?? "" };
}

function envFiles(folder: string): string[] {
  try {
    return fs.readdirSync(folder).filter((name) => ENV_FILE.test(name)).sort().map((name) => path.join(folder, name));
  } catch {
    return []; // A pasta pode ter sido apagada.
  }
}

function readEnv(file: string): Record<string, string | undefined> {
  try {
    return parseEnv(fs.readFileSync(file, "utf8").replace(/^\uFEFF/, ""));
  } catch {
    return {};
  }
}

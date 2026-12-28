import { parseMemory } from "./memory.ts";
import { parseName } from "./names.ts";
import type { AppConfig } from "./types.ts";

export function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Valida o bloco "apps", que pode ter sido editado à mão.
 * @param source de onde veio, para a mensagem de erro
 */
export function parseApps(raw: unknown, source: string): Map<string, AppConfig> {
  if (!isObject(raw)) throw new Error(`${source}: "apps" deve ser um objeto`);
  const apps = new Map<string, AppConfig>();
  for (const [rawName, rawValue] of Object.entries(raw)) {
    const name = parseName(rawName);
    const rawApp = withoutNulls(rawValue);
    const problem = findProblem(rawApp);
    if (problem) throw new Error(`${source}: app "${name}": ${problem}`);
    apps.set(name, rawApp as AppConfig);
  }
  return apps;
}

/** null é um controle desligado, como o "pmx init" gera: equivale a não ter o campo. */
function withoutNulls(app: unknown): unknown {
  return isObject(app) ? Object.fromEntries(Object.entries(app).filter(([, value]) => value !== null)) : app;
}

function findProblem(app: unknown): string | undefined {
  if (!isObject(app)) return "deve ser um objeto";
  const { command, cwd, env, port, autorestart, health, maxMemory, metrics, restartAt } = app;
  if (typeof command !== "string" || !command.trim()) return 'falta "command"';
  if (cwd !== undefined && typeof cwd !== "string") return '"cwd" deve ser texto';
  if (port !== undefined && !isPort(port)) return '"port" deve ser um número entre 1 e 65535';
  if (autorestart !== undefined && typeof autorestart !== "boolean") return '"autorestart" deve ser true ou false';
  if (metrics !== undefined && typeof metrics !== "boolean") return '"metrics" deve ser true ou false';
  if (env !== undefined && !isTextMap(env)) return '"env" deve conter apenas textos';
  if (health !== undefined && !isHealthTarget(health)) return '"health" deve ser um caminho, como "/health", ou uma URL http';
  if (typeof health === "string" && health.startsWith("/") && !port) return '"health" com um caminho precisa de "port"';
  if (maxMemory !== undefined && !(typeof maxMemory === "string" && parseMemory(maxMemory))) {
    return '"maxMemory" deve ser como "300M" ou "1G"';
  }
  if (restartAt !== undefined && !(typeof restartAt === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(restartAt))) return '"restartAt" deve ser um horário como "04:00"';
  return undefined;
}

/** Endereço completo a checar, se o app tiver um. */
export function healthUrl({ health, port }: AppConfig): string | undefined {
  return health?.startsWith("/") ? `http://localhost:${port}${health}` : health;
}

function isHealthTarget(value: unknown): boolean {
  return typeof value === "string" && (value.startsWith("/") || (/^https?:\/\//.test(value) && URL.canParse(value)));
}

function isPort(value: unknown): boolean {
  return typeof value === "number" && Number.isInteger(value) && value > 0 && value < 65536;
}

function isTextMap(value: unknown): boolean {
  return isObject(value) && Object.values(value).every((v) => typeof v === "string");
}

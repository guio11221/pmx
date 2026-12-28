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
  for (const [rawName, rawApp] of Object.entries(raw)) {
    const name = parseName(rawName);
    const problem = findProblem(rawApp);
    if (problem) throw new Error(`${source}: app "${name}": ${problem}`);
    apps.set(name, rawApp as AppConfig);
  }
  return apps;
}

function findProblem(app: unknown): string | undefined {
  if (!isObject(app)) return "deve ser um objeto";
  const { command, cwd, env, port, autorestart } = app;
  if (typeof command !== "string" || !command.trim()) return 'falta "command"';
  if (cwd !== undefined && typeof cwd !== "string") return '"cwd" deve ser texto';
  if (port !== undefined && !isPort(port)) return '"port" deve ser um número entre 1 e 65535';
  if (autorestart !== undefined && typeof autorestart !== "boolean") return '"autorestart" deve ser true ou false';
  if (env !== undefined && !isTextMap(env)) return '"env" deve conter apenas textos';
  return undefined;
}

function isPort(value: unknown): boolean {
  return typeof value === "number" && Number.isInteger(value) && value > 0 && value < 65536;
}

function isTextMap(value: unknown): boolean {
  return isObject(value) && Object.values(value).every((v) => typeof v === "string");
}

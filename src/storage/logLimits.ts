import fs from "node:fs";
import type { LogLimits } from "../shared/link.ts";
import { JsonFile } from "./JsonFile.ts";
import type { RotationLimits } from "./LogFile.ts";
import { paths } from "./paths.ts";

export const USUAL_LIMITS: LogLimits = { megabytes: 10, copies: 5, days: 90 };
const RANGES: Record<keyof LogLimits, [min: number, max: number]> = { megabytes: [1, 500], copies: [1, 20], days: [1, 365] };

let cache: { version: string; all: Record<string, unknown> } | undefined;

/** O agente grava e o daemon lê, e ele confere os logs a todo instante: só abre o arquivo de novo se mudou. */
function load(): Record<string, unknown> {
  const stat = fs.statSync(paths.logLimits, { throwIfNoEntry: false });
  const version = stat ? `${stat.ino} ${stat.mtimeMs} ${stat.size}` : "";
  if (cache?.version === version) return cache.all;
  let all: Record<string, unknown> = {};
  try {
    all = (new JsonFile(paths.logLimits).read() as Record<string, unknown> | undefined) ?? {};
  } catch (e) {
    // Um arquivo estragado não pode parar a verificação dos apps. Vale o último lido.
    console.error(e);
    all = cache?.all ?? {};
  }
  cache = { version, all };
  return all;
}

/** Um valor fora do intervalo, de um arquivo mexido à mão, não pode apagar os logs. */
function read(value: unknown): LogLimits | undefined {
  const limits = value as LogLimits | undefined;
  const names = Object.keys(RANGES) as Array<keyof LogLimits>;
  if (!limits || !names.every((n) => Number.isInteger(limits[n]) && limits[n] >= RANGES[n][0] && limits[n] <= RANGES[n][1])) return undefined;
  return { megabytes: limits.megabytes, copies: limits.copies, days: limits.days };
}

/** Quanto guardar dos logs de cada app. Quem não escolheu nada fica com o de sempre. */
export const logLimits = {
  of: (key: string): LogLimits => read(load()[key]) ?? USUAL_LIMITS,
  set(key: string, wanted: LogLimits): void {
    const limits = read(wanted);
    if (!limits) throw new Error("Guarde de 1 a 500 MB por arquivo, de 1 a 20 cópias e de 1 a 365 dias.");
    new JsonFile(paths.logLimits).write({ ...load(), [key]: limits });
  },
  rotation(key: string): RotationLimits {
    const { megabytes, copies, days } = logLimits.of(key);
    return { maxBytes: megabytes * 1024 * 1024, backups: copies, days };
  },
};

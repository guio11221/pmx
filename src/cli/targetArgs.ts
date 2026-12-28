import { parseArgs } from "node:util";
import { ALL } from "../config/names.ts";
import type { TargetQuery } from "../config/TargetResolver.ts";

/** Interpreta "[alvo...]", comum à maioria dos comandos. */
export function parseTargets(args: string[], cwd: string): TargetQuery {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: { all: { type: "boolean", short: "a" } },
  });
  return { cwd, targets: withAll(positionals, values.all) };
}

/** "--all" é outra forma de escrever o alvo "all". */
export function withAll(targets: string[], all?: boolean): string[] {
  return all ? [ALL] : targets;
}

export function parseInteger(text: string | undefined, option: string): number {
  if (!text || !/^\d+$/.test(text)) throw new Error(`${option} deve ser um número: "${text ?? ""}"`);
  return Number(text);
}

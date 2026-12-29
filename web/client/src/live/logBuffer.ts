import type { LogTarget } from "@web/api.ts";
import { targetId } from "../lib/target.ts";
import type { LogEntry } from "./useLive.ts";

/** O que chegou de um app de uma vez. `reset`: é o log inteiro dele, e o que havia sai. */
export interface LogBatch extends LogTarget {
  reset: boolean;
  lines: LogEntry[];
}

/** Junta o que chegou e tira as linhas mais antigas de cada app que passarem de `max`. */
export function addBatches(old: LogEntry[], batches: LogBatch[], max: number): LogEntry[] {
  let all = old;
  let added: LogEntry[] = [];
  for (const batch of batches) {
    if (batch.reset) {
      const others = (l: LogEntry) => l.machineId !== batch.machineId || l.key !== batch.key;
      all = all.filter(others);
      added = added.filter(others);
    }
    // Um a um: espalhar dezenas de milhares de linhas em argumentos estoura a pilha.
    for (const line of batch.lines) added.push(line);
  }
  all = all.concat(added);
  const excess = new Map<string, number>();
  for (const line of all) excess.set(targetId(line), (excess.get(targetId(line)) ?? -max) + 1);
  if (![...excess.values()].some((n) => n > 0)) return all;
  return all.filter((line) => {
    const id = targetId(line);
    const left = excess.get(id)!;
    if (left <= 0) return true;
    excess.set(id, left - 1);
    return false;
  });
}

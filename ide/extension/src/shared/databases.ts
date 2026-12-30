import type { DatabaseJob, DatabaseResult, LinkDatabase } from "../../../../src/shared/link.ts";
import { bytes, duration } from "./format.ts";

const STEPS: Record<DatabaseJob["step"], string> = { waiting: "Esperando a vez", "stop-apps": "Parando os apps", backup: "Fazendo o backup", restore: "Restaurando", finish: "Finalizando" };
export function describeJob({ kind, step, bytes: size }: DatabaseJob): string {
  if (kind === "restore" && step === "backup") return `Guardando o que há agora${size ? `, ${bytes(size)}` : ""}`;
  return STEPS[step] + (step === "backup" && size ? `, ${bytes(size)}` : "");
}

export function describeResult({ kind, auto, problem, retrying, ms }: DatabaseResult): string {
  const what = kind === "restore" ? "A restauração" : auto ? "O backup automático" : "O backup";
  if (!problem) return `${what} deu certo em ${duration(ms)}`;
  return `${what} não deu certo: ${problem}${retrying ? " O PMX tenta de novo em 10 minutos." : ""}`;
}

export const BACKUP_KINDS = { auto: "automático", manual: "manual", before: "antes de restaurar" };

/** Um banco sem cópia recente. `now`: o relógio da máquina. */
export function backupState({ backups, schedule, last }: LinkDatabase, now: number): { kind: "good" | "wait" | "bad"; text: string } {
  const newest = backups.find((b) => b.kind !== "before");
  const age = newest && `há ${duration(now - newest.at)}`;
  if (last?.kind === "backup" && last.problem && !last.retrying) return { kind: "bad", text: `Falhou${age ? `, último ${age}` : ""}` };
  if (!newest) return { kind: "wait", text: schedule ? "Nenhum ainda" : "Sem backup" };
  return { kind: schedule ? "good" : "wait", text: schedule ? age! : `${age}, sem horário` };
}

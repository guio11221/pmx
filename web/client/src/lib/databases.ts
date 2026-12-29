import type { DatabaseJob, DatabaseRequest, DatabaseResult, LinkDatabase } from "@pmx/link.ts";
import type { MachineInfo } from "@web/api.ts";
import { canDo, NO_SERVER_ACCESS } from "./access.ts";
import { bytes } from "./files.ts";
import { duration } from "./format.ts";

/** Faz um pedido sobre um banco. Se faltar confirmar a senha, ela é pedida antes. */
export type AskDatabase = <T = void>(machineId: string, request: DatabaseRequest) => Promise<T>;

/** Por que não dá para cuidar dos bancos desta máquina. */
export function whyNoDatabases(machine: MachineInfo): { text: string; command?: string } | undefined {
  const { online, terminal } = machine;
  if (!canDo(machine, "full")) return { text: NO_SERVER_ACCESS };
  if (!online) return { text: "Este servidor está desconectado." };
  if (!terminal?.databases) return { text: "O PMX deste servidor é de uma versão anterior. Na pasta dele, rode npm run build e depois o comando abaixo. Os apps não param.", command: "pmx link --terminal" };
  if (!terminal.enabled) return { text: "O acesso aos bancos ainda não foi liberado. Por segurança, isso só se faz no próprio servidor, uma vez:", command: "pmx link --terminal" };
  return undefined;
}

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

/** O nome do arquivo baixado: "loja 2026-12-28 03-00.dump". */
export function backupName(database: string, at: number): string {
  const date = new Date(at);
  const two = (n: number) => String(n).padStart(2, "0");
  return `${database.replace(/[^\p{L}\p{N}_-]+/gu, "-")} ${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())} ${two(date.getHours())}-${two(date.getMinutes())}.dump`;
}

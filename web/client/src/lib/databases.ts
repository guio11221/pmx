import type { DatabaseRequest } from "@pmx/link.ts";
import type { MachineInfo } from "@web/api.ts";
import { canDo, NO_SERVER_ACCESS } from "./access.ts";

export * from "../../../../ide/extension/src/shared/databases.ts";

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

/** O nome do arquivo baixado: "loja 2026-12-28 03-00.dump". */
export function backupName(database: string, at: number): string {
  const date = new Date(at);
  const two = (n: number) => String(n).padStart(2, "0");
  return `${database.replace(/[^\p{L}\p{N}_-]+/gu, "-")} ${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())} ${two(date.getHours())}-${two(date.getMinutes())}.dump`;
}

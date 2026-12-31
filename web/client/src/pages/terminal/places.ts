import type { MachineInfo } from "@web/api.ts";
import { canDo, NO_SERVER_ACCESS } from "@/lib/access.ts";
import { splitPath } from "@/lib/files.ts";
import { ago, splitKey } from "@/lib/format.ts";
import { programTitle, serverColor, shellPlace, type TerminalTheme } from "@/lib/terminalLook.ts";
import type { TerminalTab } from "./TerminalCenter.ts";

/** O que falta para o terminal abrir neste servidor. `command`: o que rodar nele. */
export function whyNot(machine: MachineInfo): { text: string; command?: string } | undefined {
  const { online, terminal, lastSeenAt } = machine;
  if (!canDo(machine, "full")) return { text: NO_SERVER_ACCESS };
  if (!online) return { text: `Desconectado${lastSeenAt ? `, visto ${ago(lastSeenAt)}` : ""}.` };
  if (!terminal) return { text: "O PMX deste servidor é de uma versão anterior. Na pasta dele, rode npm run build e depois o comando abaixo. Os apps não param.", command: "pmx link --terminal" };
  if (!terminal.enabled) return { text: "Ainda não foi liberado. Por segurança, isso só se faz no próprio servidor:", command: "pmx link --terminal" };
  return undefined;
}

export const canOpen = (machine: MachineInfo): boolean => whyNot(machine) === undefined;

/** Cada servidor fica sempre com a mesma cor, pela ordem em que foi cadastrado. */
export function colorsOf(machines: MachineInfo[], theme: TerminalTheme): Map<string, string> {
  return new Map(machines.toSorted((a, b) => a.createdAt - b.createdAt).map(({ id }, i) => [id, serverColor(theme, i)]));
}

export function nameOf(tab: TerminalTab, machines: MachineInfo[]): string {
  if (tab.name) return tab.name;
  if (tab.key) return splitKey(tab.key).name;
  return (tab.folder && splitPath(tab.folder).name) || machines.find(({ id }) => id === tab.machineId)?.name || "Servidor";
}

/** Onde o shell está ou, se ele não disser, o programa que roda nele. */
export const whereOf = ({ title }: TerminalTab): string | undefined => shellPlace(title)?.folder ?? programTitle(title);

/** Só o fim do caminho, para caber em uma aba. */
export function shortWhere(tab: TerminalTab): string | undefined {
  const where = whereOf(tab);
  return where?.startsWith("/") || where?.startsWith("~/") ? splitPath(where).name || where : where;
}

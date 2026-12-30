import type { MachineInfo } from "../../../web/shared/api.ts";
import { projectOf } from "./apps.ts";
import { toUriPath } from "./link.ts";

/** Um projeto que dá para abrir a partir desta janela. */
export interface ProjectChoice {
  machine: { id: string; name: string };
  name: string;
  folder: string;
  running: number;
  total: number;
}

/** Os projetos que a pessoa pode abrir, com os do servidor da janela primeiro. O que já está aberto nela fica de fora. */
export function projectChoices(machines: MachineInfo[], current: { machineId: string; folder?: string }): ProjectChoice[] {
  const isHere = ({ id }: { id: string }) => id === current.machineId;
  return machines
    // A IDE abre com os arquivos e o terminal, então pede o servidor inteiro e um PMX que saiba atendê-la.
    .filter(({ online, terminal, access }) => online && terminal?.enabled && terminal.editor && access.server === "full")
    .flatMap(({ id, name, projects, apps }) => projects.map((project): ProjectChoice => {
      const own = apps.filter(({ key }) => projectOf(key) === project.name);
      return { machine: { id, name }, name: project.name, folder: project.folder, running: own.filter(({ status, off }) => status === "online" && !off).length, total: own.length };
    }))
    .filter(({ machine, folder }) => !(isHere(machine) && toUriPath(folder).toLowerCase() === current.folder?.toLowerCase()))
    .sort((a, b) => Number(isHere(b.machine)) - Number(isHere(a.machine)) || a.machine.name.localeCompare(b.machine.name) || a.name.localeCompare(b.name));
}

/** De "/c:/srv/loja", como o VS Code escreve, "C:\srv\loja". */
export function fromUriPath(path: string): string {
  return /^\/[a-z]:/i.test(path) ? `${path[1]!.toUpperCase()}:${path.slice(3).replaceAll("/", "\\")}` : path;
}

/** Onde, no painel, fica o botão que abre esta pasta na IDE. */
export const panelFolder = (panel: string, machineId: string, folder: string): string => `${panel}/files/${encodeURIComponent(machineId)}?${new URLSearchParams({ folder })}`;

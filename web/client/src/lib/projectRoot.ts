import type { MachineInfo } from "@web/api.ts";
import { appFolders } from "./files.ts";
import { isUnder } from "./openFiles.ts";

/** A pasta do projeto em volta desta: o repositório do Git ou, sem ele, onde o app roda. Fora de um projeto, ela mesma. */
export function projectRoot(machine: MachineInfo, folder: string): string {
  const around = (paths: string[]) => paths.filter((path) => isUnder(folder, path)).sort((a, b) => b.length - a.length)[0];
  return around(machine.repos.map(({ root }) => root)) ?? around(appFolders(machine).map(({ path }) => path)) ?? folder;
}

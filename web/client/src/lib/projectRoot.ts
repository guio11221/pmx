import type { MachineInfo } from "@web/api.ts";
import { appFolders, crumbsOf, splitPath } from "./files.ts";
import { isUnder } from "./openFiles.ts";

/** A pasta do projeto em volta desta: o repositório do Git ou, sem ele, onde o app roda. */
export function projectAround(machine: MachineInfo, folder: string): string | undefined {
  const around = (paths: string[]) => paths.filter((path) => isUnder(folder, path)).sort((a, b) => b.length - a.length)[0];
  return around(machine.repos.map(({ root }) => root)) ?? around(appFolders(machine).map(({ path }) => path));
}

/** Os projetos em que os apps desta máquina rodam. Vários apps no mesmo repositório são um só. */
export function projectsIn(machine: MachineInfo): Array<{ root: string; apps: string[] }> {
  const projects = new Map<string, string[]>();
  for (const { path, apps } of appFolders(machine)) {
    const root = projectAround(machine, path) ?? path;
    projects.set(root, [...(projects.get(root) ?? []), ...apps]);
  }
  return [...projects].map(([root, apps]) => ({ root, apps }));
}

/** O caminho para mostrar e clicar. Dentro de um projeto, começa nele: sair é escolher outro. */
export function crumbsIn(folder: string, project: string | undefined): Array<{ name: string; path: string }> {
  if (!project) return crumbsOf(folder);
  return [{ name: splitPath(project).name, path: project }, ...crumbsOf(folder).filter(({ path }) => path !== project && isUnder(path, project))];
}

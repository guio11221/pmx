import path from "node:path";
import { ALL, appKey, splitKey } from "./names.ts";
import type { Project } from "./types.ts";

export interface TargetQuery {
  /** Cada um pode ser id, "all", "projeto", "app" ou "projeto/app". Vazio: o projeto da pasta atual. */
  targets: string[];
  cwd: string;
}

/** Traduz o que a pessoa digitou nas chaves dos apps a que ela se refere. */
export class TargetResolver {
  private readonly projects: Project[];
  private readonly keys: string[];
  private readonly ids: ReadonlyMap<string, number>;

  /** @param running apps em execução, que podem já ter saído da configuração */
  constructor(projects: Project[], ids: ReadonlyMap<string, number>, running: string[] = []) {
    this.projects = projects;
    this.ids = ids;
    this.keys = [...new Set([...configuredKeys(projects), ...running])];
  }

  /** Sem repetição, mesmo que um app seja citado de duas formas. */
  resolve({ targets, cwd }: TargetQuery): string[] {
    const here = this.projectAt(cwd);
    if (!targets.length) {
      if (!here) throw new Error("Nenhum projeto nesta pasta. Crie a configuração com pmx init, ou informe um id, um nome ou all.");
      return this.appsOf(here);
    }
    return [...new Set(targets.flatMap((target) => this.resolveOne(target.toLowerCase(), here)))];
  }

  private resolveOne(target: string, here?: Project): string[] {
    if (target === ALL) return this.keys;
    if (/^\d+$/.test(target)) {
      const key = this.keys.find((k) => this.ids.get(k) === Number(target));
      if (key) return [key];
      // Sem esse id, ainda pode ser um nome: uma pasta chamada "2024", por exemplo.
    }

    const project = this.projects.find((p) => p.name === splitKey(target).project);
    if (target.includes("/")) {
      if (project?.error) throw new Error(project.error);
      if (!this.keys.includes(target)) throw new Error(`App "${target}" não encontrado.`);
      return [target];
    }
    if (project) return this.appsOf(project);
    return [this.findApp(target, here)];
  }

  private appsOf(project: Project): string[] {
    if (project.error) throw new Error(project.error);
    return this.keys.filter((k) => splitKey(k).project === project.name);
  }

  /** Procura pelo nome do app: primeiro no projeto da pasta atual, depois em todos. */
  private findApp(name: string, here?: Project): string {
    if (here && this.keys.includes(appKey(here.name, name))) return appKey(here.name, name);
    const matches = this.keys.filter((k) => splitKey(k).app === name);
    if (matches.length > 1) {
      const options = matches.map((k) => `${k} (id ${this.ids.get(k) ?? "?"})`).join(", ");
      throw new Error(`"${name}" existe em mais de um projeto: ${options}`);
    }
    if (!matches[0]) throw new Error(`"${name}" não encontrado. Veja a lista com pmx list, ou cadastre com: pmx start "<comando>" --name ${name}`);
    return matches[0];
  }

  /** O projeto mais específico que contém a pasta. */
  projectAt(cwd: string): Project | undefined {
    return this.projects
      .filter((p) => contains(p.path, cwd))
      .sort((a, b) => b.path.length - a.path.length)[0];
  }
}

export function configuredKeys(projects: Project[]): string[] {
  return projects.flatMap((p) => [...p.apps.keys()].map((app) => appKey(p.name, app)));
}

function contains(parent: string, child: string): boolean {
  const relative = path.relative(parent, child);
  return relative === "" || (!path.isAbsolute(relative) && relative.split(path.sep)[0] !== "..");
}

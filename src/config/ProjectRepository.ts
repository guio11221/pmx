import fs from "node:fs";
import path from "node:path";
import { JsonFile } from "../storage/JsonFile.ts";
import { appKey, nameFromFolder, parseName, splitKey } from "./names.ts";
import { isObject, parseApps } from "./parseApps.ts";
import { PROJECT_FILE, type AppConfig, type Project } from "./types.ts";

export interface NewApp {
  /** Pasta onde o comando foi digitado. */
  cwd: string;
  name: string;
  app: AppConfig;
  /** Padrão: o projeto desta pasta, ou um novo com o nome dela. */
  project?: string;
}

/**
 * Os projetos cadastrados.
 *
 * Lê do disco a cada consulta, para que edições feitas à mão valham sem reiniciar o daemon.
 * Só o daemon grava; a CLI apenas lê.
 */
export class ProjectRepository {
  private readonly file: JsonFile;

  constructor(configPath: string) {
    this.file = new JsonFile(configPath);
  }

  list(): Project[] {
    const raw = this.file.read() ?? { projects: {} };
    if (!isObject(raw) || !isObject(raw.projects)) throw new Error(`${this.file.path}: falta "projects"`);
    return Object.entries(raw.projects).map(([name, project]) => this.parseProject(name, project));
  }

  /** Configuração de um app e a pasta onde ele roda. */
  getApp(key: string): { app: AppConfig; cwd: string } {
    const names = splitKey(key);
    const project = this.list().find((p) => p.name === names.project);
    if (project?.error) throw new Error(project.error);
    const app = project?.apps.get(names.app);
    if (!project || !app) throw new Error(`App "${key}" não está mais na configuração.`);
    return { app, cwd: path.resolve(project.path, app.cwd ?? ".") };
  }

  /** Cadastra um app e devolve a chave dele. */
  addApp({ cwd, name: rawName, app, project: projectName }: NewApp): string {
    const name = parseName(rawName);
    parseApps({ [name]: app }, "pmx start");

    const projects = this.list();
    let project = projectName
      ? projects.find((p) => p.name === parseName(projectName))
      : projects.find((p) => isSameFolder(p.path, cwd));
    if (!project) {
      project = this.newProject(projects, cwd, projectName);
      projects.push(project);
    }
    if (project.fromFile) {
      throw new Error(`"${project.name}" usa um ${PROJECT_FILE}. Adicione o app em ${path.join(project.path, PROJECT_FILE)}.`);
    }
    const key = appKey(project.name, name);
    if (project.apps.has(name)) throw new Error(`"${key}" já existe. Inicie com: pmx start ${key}, ou use --name para cadastrar outro.`);

    // Com --project, o comando pode ter sido digitado em outra pasta: é nela que o app roda.
    const folder = path.relative(project.path, cwd);
    project.apps.set(name, folder ? { ...app, cwd: folder } : app);
    this.save(projects);
    return key;
  }

  /** Cadastra a pasta mais próxima que tiver um pmx.json, se ainda não estiver cadastrada. */
  registerProjectFile(cwd: string): void {
    const folder = findProjectFolder(cwd);
    if (!folder) return;
    const projects = this.list();
    if (projects.some((p) => isSameFolder(p.path, folder))) return;

    const file = path.join(folder, PROJECT_FILE);
    const raw = new JsonFile(file).read();
    if (!isObject(raw)) throw new Error(`${file}: deve ser um objeto`);
    const apps = parseApps(raw.apps, file);
    const name = parseName(typeof raw.name === "string" ? raw.name : nameFromFolder(path.basename(folder)));
    const taken = projects.find((p) => p.name === name);
    if (taken) throw new Error(`Já existe um projeto "${name}" em ${taken.path}. Mude o "name" em ${file}.`);
    this.save([...projects, { name, path: folder, apps, fromFile: true }]);
  }

  removeProject(name: string): void {
    this.save(this.list().filter((p) => p.name !== name));
  }

  removeApps(keys: string[]): void {
    const projects = this.list();
    for (const key of keys) {
      const names = splitKey(key);
      projects.find((p) => p.name === names.project)?.apps.delete(names.app);
    }
    this.save(projects);
  }

  private parseProject(rawName: string, raw: unknown): Project {
    const name = parseName(rawName);
    if (!isObject(raw) || typeof raw.path !== "string") throw new Error(`${this.file.path}: "${name}" sem "path"`);

    const project: Project = { name, path: raw.path, apps: new Map(), fromFile: false };
    const file = path.join(raw.path, PROJECT_FILE);
    // Um projeto com arquivo quebrado não pode impedir o uso dos outros.
    try {
      project.fromFile = fs.existsSync(file);
      const source = project.fromFile ? new JsonFile(file).read() : raw;
      const apps = isObject(source) ? (source.apps ?? {}) : {};
      project.apps = parseApps(apps, project.fromFile ? file : this.file.path);
    } catch (e) {
      project.error = (e as Error).message;
    }
    return project;
  }

  private newProject(existing: Project[], cwd: string, wantedName?: string): Project {
    const name = parseName(wantedName ?? nameFromFolder(path.basename(cwd)));
    const taken = existing.find((p) => p.name === name);
    if (taken) throw new Error(`Já existe um projeto "${name}" em ${taken.path}. Use --project com outro nome.`);
    return { name, path: cwd, apps: new Map(), fromFile: fs.existsSync(path.join(cwd, PROJECT_FILE)) };
  }

  private save(projects: Project[]): void {
    // Regravar apagaria os apps que não conseguimos ler.
    const broken = projects.find((p) => p.error && !p.fromFile);
    if (broken) throw new Error(broken.error);
    const entries = projects.map((p) => [
      p.name,
      p.fromFile ? { path: p.path } : { path: p.path, apps: Object.fromEntries(p.apps) },
    ]);
    this.file.write({ projects: Object.fromEntries(entries) });
  }
}

/** path.relative no Windows ignora maiúsculas e minúsculas, como o sistema de arquivos. */
export function isSameFolder(a: string, b: string): boolean {
  return path.relative(a, b) === "";
}

/** Sobe a partir de `cwd` até achar uma pasta com pmx.json. */
function findProjectFolder(cwd: string): string | undefined {
  let folder = path.resolve(cwd);
  while (!fs.existsSync(path.join(folder, PROJECT_FILE))) {
    const parent = path.dirname(folder);
    if (parent === folder) return undefined;
    folder = parent;
  }
  return folder;
}

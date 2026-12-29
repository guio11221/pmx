import fs from "node:fs";
import path from "node:path";
import type { AppSettings } from "../shared/protocol.ts";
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

  /** Muda os controles de um app onde ele está configurado. O comando, a pasta e o env não mudam por aqui. */
  changeSettings(key: string, settings: AppSettings): void {
    const { app } = this.getApp(key);
    // Um endereço completo faria o daemon acessar qualquer site. Só vale o que já estava lá.
    if (settings.health && !settings.health.startsWith("/") && settings.health !== app.health) {
      throw new Error('A checagem de saúde deve ser um caminho do app, como "/health".');
    }
    const names = splitKey(key);
    const project = this.list().find((p) => p.name === names.project)!;
    const file = project.fromFile ? new JsonFile(path.join(project.path, PROJECT_FILE)) : this.file;
    const raw = file.read() as Record<string, unknown>;
    // Direto no JSON lido, para guardar a ordem e os campos que o PMX não conhece.
    const apps = (project.fromFile ? raw.apps : findNamed(raw.projects as Record<string, unknown>, names.project).apps) as Record<string, unknown>;
    const target = findNamed(apps, names.app);
    for (const [field, value] of Object.entries(controlsOf(settings))) {
      const implied = value === undefined || (field in DEFAULTS && value === DEFAULTS[field as keyof typeof DEFAULTS]);
      if (!implied) target[field] = value;
      else if (field in target) target[field] = value ?? null; // Continua à vista, como o "pmx init" deixa.
    }
    parseApps(apps, file.path);
    file.write(raw);
  }

  removeProject(name: string): void {
    this.save(this.list().filter((p) => p.name !== name));
  }

  /** Tira os apps de onde estão configurados e devolve os pmx.json que mudaram. */
  removeApps(keys: string[]): string[] {
    let projects = this.list();
    const files: string[] = [];
    for (const project of [...projects]) {
      const gone = keys.map(splitKey).filter((k) => k.project === project.name && project.apps.has(k.app)).map((k) => k.app);
      if (!gone.length) continue;
      for (const app of gone) project.apps.delete(app);
      if (!project.fromFile) continue;
      if (!project.apps.size) {
        // Sem nenhum app, o arquivo seria inválido: sai o cadastro, e o arquivo fica como está.
        projects = projects.filter((p) => p !== project);
        continue;
      }
      const file = new JsonFile(path.join(project.path, PROJECT_FILE));
      const raw = file.read() as { apps: Record<string, unknown> };
      // Direto no JSON lido, para guardar a ordem e os campos que o PMX não conhece.
      for (const name of Object.keys(raw.apps)) if (gone.includes(parseName(name))) delete raw.apps[name];
      file.write(raw);
      files.push(file.path);
    }
    this.save(projects);
    return files;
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

const DEFAULTS = { autorestart: true, metrics: true };

/** Campo a campo, para um pedido com algo a mais não chegar ao arquivo. */
export function controlsOf({ port, health, maxMemory, autorestart, restartAt, metrics }: AppConfig | AppSettings): AppSettings {
  return { port, health, maxMemory, autorestart: autorestart ?? true, restartAt, metrics: metrics ?? true };
}

/** O item com este nome, que no arquivo pode estar escrito com maiúsculas. */
function findNamed(items: Record<string, unknown>, name: string): Record<string, unknown> {
  const found = Object.entries(items).find(([raw]) => parseName(raw) === name)?.[1];
  if (!isObject(found)) throw new Error(`"${name}" não está mais na configuração.`);
  return found;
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

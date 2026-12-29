import fs from "node:fs";
import path from "node:path";
import { nameFromFolder } from "../../config/names.ts";
import { isObject } from "../../config/parseApps.ts";
import type { AppConfig } from "../../config/types.ts";
import { isWindows } from "../../system/platform.ts";
import { JsonFile } from "../../storage/JsonFile.ts";

export interface DetectedApp {
  name: string;
  app: AppConfig;
  /** De onde veio, para a pessoa entender a escolha: 'script "dev" do package.json'. */
  reason: string;
}

type Found = Omit<DetectedApp, "name">;

/** Do mais específico de desenvolvimento para o mais genérico. */
const DEV_SCRIPTS = ["dev", "start:dev", "develop", "serve", "start"];
/** Em um servidor, o contrário: o que roda o projeto já compilado. */
const SERVER_SCRIPTS = ["start:prod", "start", "serve", "dev", "start:dev", "develop"];
/** O arquivo de trava diz qual gerenciador o projeto usa. */
const PACKAGE_MANAGERS: ReadonlyArray<readonly [lockFile: string, run: string]> = [
  ["pnpm-lock.yaml", "pnpm run"],
  ["yarn.lock", "yarn run"],
  ["bun.lock", "bun run"],
  ["bun.lockb", "bun run"],
];
/** Pastas que costumam agrupar os projetos de um monorepo. */
const GROUP_FOLDERS = new Set(["apps", "packages", "services"]);
const IGNORED_FOLDERS = new Set(["node_modules", "dist", "build", "out", "target", "vendor", "venv"]);

/**
 * Descobre como rodar um projeto olhando os arquivos dele. Não executa nada.
 * Se a pasta em si não for um projeto, procura nas subpastas.
 */
export class ProjectDetector {
  private readonly root: string;
  private readonly scripts: string[];

  /** `forServer`: prefere o que roda o projeto já compilado ao modo de desenvolvimento. */
  constructor(root: string, forServer = false) {
    this.root = root;
    this.scripts = forServer ? SERVER_SCRIPTS : DEV_SCRIPTS;
  }

  detect(): DetectedApp[] {
    const own = this.detectFolder(this.root);
    if (own) return [{ name: nameFromFolder(path.basename(this.root)), ...own }];

    const names = new Set<string>();
    return this.subfolders().flatMap((folder) => {
      const found = this.detectFolder(folder);
      if (!found) return [];
      const name = uniqueName(nameFromFolder(path.basename(folder)), names);
      names.add(name);
      const cwd = path.relative(this.root, folder).replaceAll("\\", "/"); // Sem "\\" escapado no JSON.
      return [{ name, reason: found.reason, app: { ...found.app, cwd } }];
    });
  }

  private subfolders(): string[] {
    return listFolders(this.root).flatMap((folder) =>
      GROUP_FOLDERS.has(path.basename(folder)) ? listFolders(folder) : [folder],
    );
  }

  private detectFolder(folder: string): Found | undefined {
    return detectNode(folder, this.root, this.scripts) ?? detectPython(folder) ?? detectOthers(folder);
  }
}

/** Acrescenta um número ao nome se ele já estiver em uso. */
export function uniqueName(name: string, taken: ReadonlySet<string>): string {
  let candidate = name;
  for (let i = 2; taken.has(candidate); i++) candidate = `${name}-${i}`;
  return candidate;
}

function detectNode(folder: string, root: string, wanted: string[]): Found | undefined {
  const manifest = readManifest(path.join(folder, "package.json"));
  if (!manifest) return undefined;
  const scripts = isObject(manifest.scripts) ? manifest.scripts : {};
  const name = wanted.find((s) => typeof scripts[s] === "string" && scripts[s].trim());
  if (name) {
    const run = packageManager(folder, root);
    const port = portFromCommand(String(scripts[name])) ?? portFromEnv(folder);
    return { app: { command: `${run} ${name}`, port }, reason: `script "${name}" do package.json` };
  }
  if (typeof manifest.main === "string" && exists(folder, manifest.main)) {
    return { app: { command: `node "${manifest.main}"`, port: portFromEnv(folder) }, reason: "main do package.json" };
  }
  return undefined;
}

function detectPython(folder: string): Found | undefined {
  const file = ["manage.py", "main.py", "app.py"].find((f) => exists(folder, f));
  if (!file) return undefined;
  // O Python do ambiente virtual tem as dependências do projeto; o do sistema, provavelmente não.
  const inVenv = isWindows ? ["Scripts", "python.exe"] : ["bin", "python"];
  const venv = [".venv", "venv"].find((v) => exists(folder, v, ...inVenv));
  const python = venv ? path.join(venv, ...inVenv) : isWindows ? "python" : "python3";
  const command = file === "manage.py" ? `${python} manage.py runserver` : `${python} ${file}`;
  return { app: { command, port: portFromEnv(folder) }, reason: file };
}

function detectOthers(folder: string): Found | undefined {
  const port = portFromEnv(folder);
  if (exists(folder, "artisan")) return { app: { command: "php artisan serve", port }, reason: "artisan (Laravel)" };
  if (exists(folder, "go.mod") && exists(folder, "main.go")) return { app: { command: "go run .", port }, reason: "go.mod" };
  if (exists(folder, "Cargo.toml") && exists(folder, "src", "main.rs")) {
    return { app: { command: "cargo run", port }, reason: "Cargo.toml" };
  }
  const project = listFiles(folder).find((f) => f.endsWith(".csproj"));
  return project ? { app: { command: "dotnet watch run", port }, reason: project } : undefined;
}

/** Em um monorepo, o arquivo de trava costuma ficar só na raiz. */
function packageManager(folder: string, root: string): string {
  const found = PACKAGE_MANAGERS.find(([lock]) => exists(folder, lock) || exists(root, lock));
  return found?.[1] ?? "npm run";
}

/** Um package.json quebrado não impede o init: só não ajuda na detecção. */
function readManifest(file: string): Record<string, unknown> | undefined {
  try {
    const manifest = new JsonFile(file).read();
    return isObject(manifest) ? manifest : undefined;
  } catch {
    return undefined;
  }
}

/** Reconhece "--port 3000", "--port=3000", "-p 3000" e "PORT=3000". */
function portFromCommand(command: string): number | undefined {
  return toPort(/(?:--port[= ]|\s-p[= ]?|\bPORT=)(\d+)\b/.exec(command)?.[1]);
}

/** Lê só a PORT do .env; o resto pode ser segredo e não deve ir para o pmx.json. */
function portFromEnv(folder: string): number | undefined {
  for (const name of [".env.local", ".env.development", ".env"]) {
    if (!exists(folder, name)) continue;
    const match = /^\s*(?:export\s+)?PORT\s*=\s*["']?(\d+)["']?\s*(?:#.*)?$/m.exec(fs.readFileSync(path.join(folder, name), "utf8"));
    if (match) return toPort(match[1]);
  }
  return undefined;
}

function toPort(text: string | undefined): number | undefined {
  const port = Number(text);
  return port > 0 && port < 65536 ? port : undefined;
}

function exists(...parts: string[]): boolean {
  return fs.existsSync(path.join(...parts));
}

function listFolders(folder: string): string[] {
  return readFolder(folder)
    .filter((e) => e.isDirectory() && !e.name.startsWith(".") && !IGNORED_FOLDERS.has(e.name))
    .map((e) => path.join(folder, e.name));
}

function listFiles(folder: string): string[] {
  return readFolder(folder).filter((e) => e.isFile()).map((e) => e.name);
}

/** Uma subpasta sem permissão de leitura é ignorada. */
function readFolder(folder: string): fs.Dirent[] {
  try {
    return fs.readdirSync(folder, { withFileTypes: true });
  } catch {
    return [];
  }
}

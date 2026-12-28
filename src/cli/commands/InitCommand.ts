import fs from "node:fs";
import path from "node:path";
import { parseArgs, styleText } from "node:util";
import { nameFromFolder, parseName } from "../../config/names.ts";
import { isSameFolder, ProjectRepository } from "../../config/ProjectRepository.ts";
import { PROJECT_FILE, type AppConfig, type Project } from "../../config/types.ts";
import { paths } from "../../storage/paths.ts";
import type { Command, CommandContext } from "../Command.ts";
import { ProjectDetector, uniqueName, type DetectedApp } from "../init/ProjectDetector.ts";
import { buildProjectFile } from "../init/projectFile.ts";

/** Usado quando não dá para descobrir como rodar o projeto. */
const PLACEHOLDER: AppConfig = { command: "npm run dev" };

export class InitCommand implements Command {
  readonly name = "init";
  readonly aliases = [];
  readonly help = [
    ["pmx init", `cria o ${PROJECT_FILE} desta pasta, já configurado`],
    ["    --name <nome>", "nome do projeto (padrão: nome da pasta)"],
    ["    --force", "substitui o arquivo se ele já existir"],
  ] as const;

  async run({ args, cwd }: CommandContext): Promise<void> {
    const { values } = parseArgs({ args, options: { name: { type: "string" }, force: { type: "boolean" } } });
    const file = path.join(cwd, PROJECT_FILE);
    if (fs.existsSync(file) && !values.force) {
      throw new Error(`Já existe um ${PROJECT_FILE} aqui. Edite-o, ou use --force para gerar outro no lugar.`);
    }

    const projects = new ProjectRepository(paths.config).list();
    const registered = projects.find((p) => isSameFolder(p.path, cwd));
    const name = chooseName(cwd, projects, registered, values.name);
    const found = findApps(cwd, registered);
    const apps = new Map(found.map(({ name, app }) => [name, app]));
    if (!found.length) apps.set(nameFromFolder(path.basename(cwd)), PLACEHOLDER);

    const content = JSON.stringify(buildProjectFile(name, apps), null, 2) + "\n";
    // "wx" falha se o arquivo surgir entre a checagem e a gravação.
    fs.writeFileSync(file, content, { flag: values.force ? "w" : "wx" });
    printResult(file, found);
  }
}

/** O nome do cadastro é mantido, porque os ids e os logs dependem dele. */
function chooseName(cwd: string, projects: Project[], registered?: Project, wanted?: string): string {
  if (registered) {
    if (wanted && parseName(wanted) !== registered.name) {
      throw new Error(`Esta pasta já está cadastrada como "${registered.name}". Para mudar: pmx delete ${registered.name}`);
    }
    return registered.name;
  }
  const taken = new Map(projects.map((p) => [p.name, p.path]));
  if (!wanted) return uniqueName(nameFromFolder(path.basename(cwd)), new Set(taken.keys()));
  const name = parseName(wanted);
  if (taken.has(name)) throw new Error(`Já existe um projeto "${name}" em ${taken.get(name)}.`);
  return name;
}

/** O que a pessoa já cadastrou vale mais; a detecção só completa a porta que faltar. */
function findApps(cwd: string, registered?: Project): DetectedApp[] {
  const detected = new ProjectDetector(cwd).detect();
  if (!registered || registered.fromFile || !registered.apps.size) return detected;
  return [...registered.apps].map(([name, app]) => {
    const same = detected.find((d) => d.app.command === app.command && (d.app.cwd ?? ".") === (app.cwd ?? "."));
    return { name, app: { ...app, port: app.port ?? same?.app.port }, reason: "já cadastrado no PMX" };
  });
}

function printResult(file: string, found: DetectedApp[]): void {
  console.log(`${styleText("green", "Criado:")} ${file}\n`);
  if (!found.length) {
    console.log("Não descobri como este projeto roda, então deixei um exemplo.");
    console.log(`Ajuste o "command" no arquivo e depois rode: ${styleText("cyan", "pmx start")}`);
    return;
  }
  for (const { name, app, reason } of found) {
    const port = app.port ? `, porta ${app.port}` : "";
    console.log(`  ${styleText("bold", name)}  ${app.command}${port}  ${styleText("gray", `(${reason})`)}`);
  }
  console.log(`\nConfira o arquivo e rode: ${styleText("cyan", "pmx start")}`);
}

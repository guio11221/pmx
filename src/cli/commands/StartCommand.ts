import fs from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import { nameFromFolder } from "../../config/names.ts";
import type { AppConfig } from "../../config/types.ts";
import type { Command, CommandContext } from "../Command.ts";
import { launch } from "../launch.ts";
import { parseInteger, withAll } from "../targetArgs.ts";
import { printReply } from "../ui/report.ts";

const USAGE = 'pmx start "<comando>" --name <app>';

interface NewApp {
  name: string;
  project?: string;
  app: AppConfig;
}

/** Ou um app novo para cadastrar, ou alvos já cadastrados. */
type StartArgs = { newApp: NewApp } | { targets: string[] };

/** Como no pm2, o mesmo comando cadastra um app novo e inicia os que já existem. */
export class StartCommand implements Command {
  readonly name = "start";
  readonly aliases = [];
  readonly help = [
    [USAGE, "cadastra na pasta atual e inicia"],
    ["    --port <n>", "confere se a porta está livre e define PORT"],
    ["    --project <nome>", "projeto (padrão: nome da pasta)"],
    ["    --health <caminho|url>", "endereço que deve responder, como /health"],
    ["    --max-memory-restart <n>", "reinicia se passar disso, como 300M ou 1G"],
    ["    --no-autorestart", "não reinicia se cair"],
    ["pmx start [alvo...]", "inicia o que já está cadastrado"],
  ] as const;

  async run({ args, cwd, client }: CommandContext): Promise<void> {
    const parsed = parseStartArgs(args, cwd);
    if ("targets" in parsed) return launch(client, "start", { cwd, targets: parsed.targets });

    const reply = await client.request({ method: "add", cwd, ...parsed.newApp });
    const added = reply.apps[0];
    if (!added) return printReply(reply);
    console.log(`Cadastrado: ${added.key} (id ${added.id})`);
    await launch(client, "start", { cwd, targets: [added.key] });
  }
}

/**
 * É um app novo se vier com alguma opção de cadastro, um texto com espaços ("npm run dev")
 * ou um arquivo JavaScript que existe. Nenhum desses pode ser id ou nome de app.
 */
export function parseStartArgs(args: string[], cwd: string): StartArgs {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      all: { type: "boolean", short: "a" },
      name: { type: "string", short: "n" },
      project: { type: "string" },
      port: { type: "string" },
      health: { type: "string" },
      "max-memory-restart": { type: "string" },
      "no-autorestart": { type: "boolean" },
    },
  });
  const { all, name, project, port, health, "max-memory-restart": maxMemory, "no-autorestart": noAutorestart } = values;
  const [first] = positionals;
  const script = first && isScript(first, cwd) ? first : undefined;
  const hasOptions = name || project || port || health || maxMemory || noAutorestart;
  const isNew = hasOptions || script || (first && /\s/.test(first));
  if (!isNew) return { targets: withAll(positionals, all) };
  if (!first) throw new Error(`Falta o comando. Uso: ${USAGE}`);

  const app: AppConfig = { command: script ? joinCommand(["node", ...positionals]) : joinCommand(positionals) };
  if (port) app.port = parseInteger(port, "--port");
  if (health) app.health = health;
  if (maxMemory) app.maxMemory = maxMemory;
  if (noAutorestart) app.autorestart = false;
  // Sem --name, usa o nome do arquivo, como o pm2, ou o da pasta.
  const defaultName = nameFromFolder(script ? path.parse(script).name : path.basename(cwd));
  return { newApp: { name: name ?? defaultName, project, app } };
}

function isScript(file: string, cwd: string): boolean {
  return /\.[cm]?js$/i.test(file) && fs.existsSync(path.resolve(cwd, file));
}

/** Um texto só já é o comando pronto; várias partes são remontadas, com aspas onde há espaço. */
function joinCommand(parts: string[]): string {
  if (parts.length === 1) return parts[0]!;
  return parts.map((part) => (/\s/.test(part) ? `"${part}"` : part)).join(" ");
}

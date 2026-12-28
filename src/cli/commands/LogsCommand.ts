import { setTimeout as sleep } from "node:timers/promises";
import { parseArgs, styleText } from "node:util";
import { IdRegistry } from "../../config/IdRegistry.ts";
import { ProjectRepository } from "../../config/ProjectRepository.ts";
import { TargetResolver } from "../../config/TargetResolver.ts";
import { paths } from "../../storage/paths.ts";
import type { Command, CommandContext } from "../Command.ts";
import { LogReader } from "../logs/LogReader.ts";
import { parseInteger, withAll } from "../targetArgs.ts";

const FOLLOW_INTERVAL_MS = 250;
const DEFAULT_LINES = "15";
const COLORS = ["cyan", "magenta", "yellow", "green", "blue"] as const;

/** Lê os arquivos direto, sem o daemon: funciona até com ele fora do ar. */
export class LogsCommand implements Command {
  readonly name = "logs";
  readonly aliases = [];
  readonly help = [
    ["pmx logs [alvo...]", "acompanha os logs ao vivo (Ctrl+C sai)"],
    ["    --lines <n>", `linhas antigas a mostrar (padrão: ${DEFAULT_LINES})`],
    ["    --nostream", "mostra e sai, sem acompanhar"],
  ] as const;

  async run({ args, cwd }: CommandContext): Promise<void> {
    const { values, positionals } = parseArgs({
      args,
      allowPositionals: true,
      options: {
        all: { type: "boolean", short: "a" },
        nostream: { type: "boolean" },
        lines: { type: "string", default: DEFAULT_LINES },
      },
    });
    const count = parseInteger(values.lines, "--lines");
    const targets = withAll(positionals, values.all || !positionals.length);
    const projects = new ProjectRepository(paths.config).list();
    const ids = new IdRegistry(paths.ids).all();
    const keys = new TargetResolver(projects, ids).resolve({ cwd, targets });
    if (!keys.length) throw new Error("Nenhum app cadastrado.");

    const sources = keys.map((key, i) => ({
      reader: new LogReader(paths.appLog(key)),
      prefix: prefixFor(keys, ids, i),
    }));
    for (const { reader, prefix } of sources) {
      print(prefix, reader.tail(count));
      if (values.nostream) print(prefix, reader.flush());
    }
    while (!values.nostream) {
      await sleep(FOLLOW_INTERVAL_MS);
      for (const { reader, prefix } of sources) print(prefix, reader.readNew());
    }
  }
}

function print(prefix: string, lines: string[]): void {
  for (const line of lines) process.stdout.write(`${prefix}${line}\n`);
}

/** Com mais de um app, cada linha diz de qual deles veio. */
function prefixFor(keys: string[], ids: ReadonlyMap<string, number>, index: number): string {
  if (keys.length === 1) return "";
  const labels = keys.map((k) => `${ids.get(k) ?? "-"}|${k}`); // Formato do pm2: "0|loja/api".
  const width = Math.max(...labels.map((l) => l.length));
  return styleText(COLORS[index % COLORS.length]!, `${labels[index]!.padEnd(width)} | `);
}

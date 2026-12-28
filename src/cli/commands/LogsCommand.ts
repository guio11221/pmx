import { setTimeout as sleep } from "node:timers/promises";
import { parseArgs } from "node:util";
import type { Command, CommandContext } from "../Command.ts";
import { resolveFromFiles } from "../configuredTargets.ts";
import { AppLogStream, type LogSource } from "../logs/AppLogStream.ts";
import { EventStream } from "../logs/EventStream.ts";
import { LogPrinter } from "../logs/LogPrinter.ts";
import { parseInteger, withAll } from "../targetArgs.ts";
import { formatEvent } from "../ui/events.ts";

/** Curto, porque a ordem entre os dois arquivos só é aproximada dentro de um intervalo. */
const FOLLOW_INTERVAL_MS = 100;
const DEFAULT_LINES = "15";

/**
 * Mostra os logs como o pm2: primeiro o final de cada arquivo, depois a saída normal e os
 * erros juntos, conforme chegam. Lê os arquivos direto, então funciona sem o daemon.
 */
export class LogsCommand implements Command {
  readonly name = "logs";
  readonly aliases = [];
  readonly help = [
    ["pmx logs [alvo...]", "acompanha saída e erros ao vivo (Ctrl+C sai)"],
    ["    --lines <n>", `linhas antigas de cada arquivo (padrão: ${DEFAULT_LINES})`],
    ["    --err / --out", "só os erros / só a saída normal"],
    ["    --nostream", "mostra e sai, sem acompanhar"],
    ["    --timestamp", "mostra a hora em que cada linha chegou"],
    ["    --highlight <texto>", "destaca um texto"],
    ["    --raw", "só o texto do app, sem prefixos"],
  ] as const;

  async run({ args, cwd }: CommandContext): Promise<void> {
    const { values, positionals } = parseArgs({
      args,
      allowPositionals: true,
      options: {
        all: { type: "boolean", short: "a" },
        err: { type: "boolean" },
        out: { type: "boolean" },
        nostream: { type: "boolean" },
        raw: { type: "boolean" },
        timestamp: { type: "boolean" },
        highlight: { type: "string" },
        lines: { type: "string", default: DEFAULT_LINES },
      },
    });
    const count = parseInteger(values.lines, "--lines");
    const { keys, ids } = resolveFromFiles({ cwd, targets: withAll(positionals, values.all || !positionals.length) });

    // As duas opções juntas equivalem a nenhuma.
    const onlyOne = values.err !== values.out;
    const sources: LogSource[] = onlyOne ? [values.err ? "error" : "out"] : ["out", "error"];
    const printer = new LogPrinter(keys, ids, values);
    const apps = keys.map((key) => new AppLogStream(key, sources));
    // Quem pede só um dos arquivos quer só o que o app escreveu, como no pm2.
    const events = onlyOne ? undefined : new EventStream(keys);

    printHistory(printer, apps, events, count);
    if (values.nostream) {
      for (const app of apps) for (const line of app.flush()) printer.line(app.key, line);
      return;
    }
    while (true) {
      await sleep(FOLLOW_INTERVAL_MS);
      for (const app of apps) for (const line of app.readNew()) printer.line(app.key, line, true);
      for (const event of events?.readNew() ?? []) printer.manager(formatEvent(event, true));
    }
  }
}

/** Um bloco por arquivo que tenha algo, precedido do que o PMX registrou. */
function printHistory(printer: LogPrinter, apps: AppLogStream[], events: EventStream | undefined, count: number): void {
  const recent = events?.tail(count) ?? [];
  if (recent.length) {
    printer.title(`Últimos ${recent.length} eventos do PMX:`);
    for (const event of recent) printer.manager(formatEvent(event, true));
    printer.blankLine();
  }
  for (const app of apps) {
    for (const { source, file, lines } of app.tail(count)) {
      if (!lines.length) continue;
      printer.title(`${file}, últimas ${lines.length} linhas:`);
      for (const text of lines) printer.line(app.key, { source, text });
      printer.blankLine();
    }
  }
}

import { parseArgs } from "node:util";
import { EventLog } from "../../storage/EventLog.ts";
import { paths } from "../../storage/paths.ts";
import type { Command, CommandContext } from "../Command.ts";
import { resolveFromFiles } from "../configuredTargets.ts";
import { parseInteger, withAll } from "../targetArgs.ts";
import { formatEvent } from "../ui/events.ts";

const DEFAULT_LINES = "30";

export class HistoryCommand implements Command {
  readonly name = "history";
  readonly aliases = [];
  readonly help = [
    ["pmx history [alvo...]", "mostra inícios, quedas e travamentos"],
    ["    --lines <n>", `quantos eventos (padrão: ${DEFAULT_LINES})`],
  ] as const;

  async run({ args, cwd }: CommandContext): Promise<void> {
    const { values, positionals } = parseArgs({
      args,
      allowPositionals: true,
      options: { all: { type: "boolean", short: "a" }, lines: { type: "string", default: DEFAULT_LINES } },
    });
    const count = parseInteger(values.lines, "--lines");
    const { keys } = resolveFromFiles({ cwd, targets: withAll(positionals, values.all || !positionals.length) });
    const events = new EventLog(paths.events).recent(keys, count);
    if (!events.length) return console.log("Nada aconteceu ainda.");
    for (const event of events) console.log(formatEvent(event, keys.length > 1));
  }
}

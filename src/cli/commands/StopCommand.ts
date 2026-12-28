import type { Command, CommandContext } from "../Command.ts";
import { parseTargets } from "../targetArgs.ts";
import { printReply } from "../ui/report.ts";

export class StopCommand implements Command {
  readonly name = "stop";
  readonly aliases = [];
  readonly help = [["pmx stop [alvo...]", "para, com todos os processos filhos"]] as const;

  async run({ args, cwd, client }: CommandContext): Promise<void> {
    printReply(await client.request({ method: "stop", ...parseTargets(args, cwd) }));
  }
}

import type { Command, CommandContext } from "../Command.ts";
import { parseTargets, withAll } from "../targetArgs.ts";
import { printReply } from "../ui/report.ts";

export class FlushCommand implements Command {
  readonly name = "flush";
  readonly aliases = [];
  readonly help = [["pmx flush [alvo...]", "esvazia os logs"]] as const;

  async run({ args, cwd, client }: CommandContext): Promise<void> {
    const query = parseTargets(args, cwd);
    // Sem alvo, limpa todos, como no pm2.
    const targets = withAll(query.targets, !query.targets.length);
    const reply = await client.request({ method: "flush", cwd, targets });
    printReply(reply);
    if (reply.message) console.log(`Logs esvaziados: ${reply.message}`);
  }
}

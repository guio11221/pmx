import type { Command, CommandContext } from "../Command.ts";
import { parseTargets } from "../targetArgs.ts";
import { printReply } from "../ui/report.ts";

export class ListCommand implements Command {
  readonly name = "list";
  readonly aliases = ["ls", "l", "ps", "status"];
  readonly help = [["pmx list [alvo...]", "lista os apps, com portas e consumo"]] as const;

  async run({ args, cwd, client }: CommandContext): Promise<void> {
    const reply = await client.request({ method: "list", ...parseTargets(args, cwd) });
    printReply(reply);
    if (!reply.apps.length && !reply.errors.length) {
      console.log('Nenhum app cadastrado. Comece com: pmx start "<comando>" --name <app>');
    }
  }
}

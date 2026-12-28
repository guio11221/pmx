import type { Command, CommandContext } from "../Command.ts";
import { launch } from "../launch.ts";
import { parseTargets } from "../targetArgs.ts";

export class RestartCommand implements Command {
  readonly name = "restart";
  readonly aliases = [];
  readonly help = [["pmx restart [alvo...]", "reinicia"]] as const;

  run({ args, cwd, client }: CommandContext): Promise<void> {
    return launch(client, "restart", parseTargets(args, cwd));
  }
}

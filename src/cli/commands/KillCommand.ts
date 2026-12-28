import { agentClient } from "../AgentClient.ts";
import type { Command, CommandContext } from "../Command.ts";
import { printReply } from "../ui/report.ts";

export class KillCommand implements Command {
  readonly name = "kill";
  readonly aliases = [];
  readonly help = [["pmx kill", "para tudo e encerra o daemon"]] as const;

  async run({ client }: CommandContext): Promise<void> {
    const reply = await client.kill();
    if (!reply?.errors.length) await agentClient.stop(); // Volta junto com o daemon.
    if (!reply) return console.log("O daemon não está rodando.");
    printReply(reply);
    if (!reply.errors.length) console.log("Tudo parado e daemon encerrado.");
  }
}

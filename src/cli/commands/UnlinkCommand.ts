import { linkStore } from "../../storage/LinkStore.ts";
import { agentClient } from "../AgentClient.ts";
import type { Command } from "../Command.ts";

export class UnlinkCommand implements Command {
  readonly name = "unlink";
  readonly aliases = [];
  readonly help = [["pmx unlink", "desconecta esta máquina do painel web"]] as const;

  async run(): Promise<void> {
    const link = linkStore.load();
    if (!link) return console.log("Esta máquina não está conectada a um painel.");
    linkStore.remove();
    await agentClient.stop();
    console.log(`Desconectada de ${link.url}. O histórico continua no painel até a máquina ser removida lá.`);
  }
}

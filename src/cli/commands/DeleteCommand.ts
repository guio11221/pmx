import type { Command, CommandContext } from "../Command.ts";
import { parseTargets } from "../targetArgs.ts";
import { printReply } from "../ui/report.ts";

export class DeleteCommand implements Command {
  readonly name = "delete";
  readonly aliases = ["del"];
  readonly help = [["pmx delete <alvo...>", "para e tira do cadastro"]] as const;

  async run({ args, cwd, client }: CommandContext): Promise<void> {
    const query = parseTargets(args, cwd);
    // Nunca usa o projeto da pasta atual por padrão: remover precisa ser explícito.
    if (!query.targets.length) throw new Error("Informe o que remover: pmx delete <alvo...>");
    const reply = await client.request({ method: "delete", ...query });
    printReply(reply);
    if (reply.message) console.log(`Removido: ${reply.message}`);
  }
}

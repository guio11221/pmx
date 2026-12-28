import { paths } from "../storage/paths.ts";
import { isSupported } from "../system/platform.ts";
import type { Command } from "./Command.ts";
import { DeleteCommand } from "./commands/DeleteCommand.ts";
import { DescribeCommand } from "./commands/DescribeCommand.ts";
import { FlushCommand } from "./commands/FlushCommand.ts";
import { HistoryCommand } from "./commands/HistoryCommand.ts";
import { InitCommand } from "./commands/InitCommand.ts";
import { KillCommand } from "./commands/KillCommand.ts";
import { LinkCommand } from "./commands/LinkCommand.ts";
import { ListCommand } from "./commands/ListCommand.ts";
import { LogsCommand } from "./commands/LogsCommand.ts";
import { MonitCommand } from "./commands/MonitCommand.ts";
import { RestartCommand } from "./commands/RestartCommand.ts";
import { StartCommand } from "./commands/StartCommand.ts";
import { StopCommand } from "./commands/StopCommand.ts";
import { UnlinkCommand } from "./commands/UnlinkCommand.ts";
import { DaemonClient } from "./DaemonClient.ts";

const HELP_NAMES = ["help", "--help", "-h"];

/** Escolhe o comando pedido e o executa. Os nomes e apelidos são os do pm2. */
export class Cli {
  /** Na ordem em que aparecem na ajuda. */
  readonly commands: readonly Command[] = [
    new InitCommand(),
    new StartCommand(),
    new StopCommand(),
    new RestartCommand(),
    new DeleteCommand(),
    new ListCommand(),
    new DescribeCommand(),
    new MonitCommand(),
    new LogsCommand(),
    new HistoryCommand(),
    new FlushCommand(),
    new LinkCommand(),
    new UnlinkCommand(),
    new KillCommand(),
  ];

  async run([name = "help", ...args]: string[]): Promise<void> {
    if (HELP_NAMES.includes(name)) return this.printHelp();
    const command = this.commands.find((c) => c.name === name || c.aliases.includes(name));
    if (!command) throw new Error(`Comando desconhecido: ${name}. Veja: pmx help`);
    if (!isSupported) throw new Error("O PMX só funciona no Windows e no Linux.");
    await command.run({ args, cwd: process.cwd(), client: new DaemonClient() });
  }

  private printHelp(): void {
    const lines = this.commands.flatMap((c) => c.help);
    const width = Math.max(...lines.map(([usage]) => usage.length));
    const aliases = this.commands.filter((c) => c.aliases.length).map((c) => `${c.name} = ${c.aliases.join(", ")}`);
    console.log(`PMX — Process Manager X
Gerencia seus projetos em desenvolvimento

${lines.map(([usage, description]) => `  ${usage.padEnd(width)}  ${description}`).join("\n")}

Alvo: id, projeto, app, projeto/app ou all (todos). Aceita vários: pmx restart 0 2.
Sem alvo, start, stop e restart usam o projeto da pasta atual; os outros mostram todos.
Apelidos: ${aliases.join("; ")}.

Se a pasta tiver um pmx.json, o "pmx start" usa a configuração dele.
Arquivos do PMX: ${paths.home}`);
  }
}

import type { DaemonClient } from "./DaemonClient.ts";

export interface CommandContext {
  /** O que veio depois do nome do comando. */
  args: string[];
  /** Pasta onde a pessoa está. */
  cwd: string;
  client: DaemonClient;
}

/** Um comando da CLI. Para criar outro, implemente esta interface e registre em Cli.ts. */
export interface Command {
  readonly name: string;
  /** Outros nomes que o pm2 aceita para o mesmo comando. */
  readonly aliases: readonly string[];
  /** Linhas que aparecem no "pmx help": [uso, descrição]. */
  readonly help: ReadonlyArray<readonly [usage: string, description: string]>;
  run(context: CommandContext): Promise<void>;
}

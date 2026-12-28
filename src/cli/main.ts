#!/usr/bin/env node
import { Cli } from "./Cli.ts";
import { printError } from "./ui/report.ts";

// Ponto de entrada do comando "pmx".

// Quem lê a saída pode fechar antes do fim, como em "pmx logs --nostream | select -first 5".
process.stdout.on("error", (e: NodeJS.ErrnoException) => {
  if (e.code === "EPIPE") process.exit(0);
  throw e;
});

try {
  await new Cli().run(process.argv.slice(2));
} catch (e) {
  printError((e as Error).message);
  process.exitCode = 1;
}

import { spawn } from "node:child_process";
import { chooseLanguage, registerLanguage } from "./extension/src/language.ts";
import { prepareApp } from "./prepareApp.ts";

// Abre a PMX IDE. A primeira vez baixa a base, e cada abertura leva a extensão como está agora.

const isTerminal = process.stdout.isTTY;
let shown = -1;
const { program, resources } = await prepareApp((percent) => {
  if (percent === shown || (!isTerminal && percent % 25)) return;
  shown = percent;
  process.stdout.write(isTerminal ? `\rBaixando a base da IDE: ${percent}%` : `Baixando a base da IDE: ${percent}%\n`);
}).catch((e: Error) => {
  console.error(e.message);
  process.exit(1);
});
registerLanguage(resources);
chooseLanguage();
if (shown >= 0) console.log("\nPronta.");
spawn(program, process.argv.slice(2), { detached: true, stdio: "ignore" }).unref();

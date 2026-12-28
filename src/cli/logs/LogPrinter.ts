import { styleText } from "node:util";
import type { LogLine, LogSource } from "./AppLogStream.ts";

export interface PrintOptions {
  /** Só o texto do app, sem prefixo; os erros saem no stderr. */
  raw?: boolean;
  /** Mostra a hora em que cada linha nova chegou. */
  timestamp?: boolean;
  /** Texto a destacar. */
  highlight?: string;
}

/** As cores do pm2: verde para a saída normal, vermelho para erros, azul para o gerenciador. */
const SOURCE_COLOR: Record<LogSource, "green" | "red"> = { out: "green", error: "red" };
const MANAGER = "PMX";

/** Escreve linhas de log no terminal com um prefixo que diz de onde vieram: "0|loja/api | ". */
export class LogPrinter {
  private readonly labels: ReadonlyMap<string, string>;
  private readonly width: number;
  private readonly options: PrintOptions;

  constructor(keys: string[], ids: ReadonlyMap<string, number>, options: PrintOptions = {}) {
    this.labels = new Map(keys.map((key) => [key, `${ids.get(key) ?? "-"}|${key}`]));
    this.width = Math.max(MANAGER.length, ...[...this.labels.values()].map((label) => label.length));
    this.options = options;
  }

  /** @param live a linha acabou de chegar, e por isso sabemos o horário dela */
  line(key: string, { source, text }: LogLine, live = false): void {
    if (this.options.raw) {
      (source === "error" ? process.stderr : process.stdout).write(`${text}\n`);
      return;
    }
    const time = live && this.options.timestamp ? styleText("gray", `${new Date().toLocaleString("sv")} `) : "";
    const prefix = styleText(SOURCE_COLOR[source], this.pad(this.labels.get(key) ?? key));
    process.stdout.write(`${time}${prefix}${this.highlighted(text)}\n`);
  }

  /** Algo que o próprio PMX tem a dizer, como uma queda. */
  manager(text: string): void {
    if (!this.options.raw) process.stdout.write(`${styleText("blue", this.pad(MANAGER))}${text}\n`);
  }

  title(text: string): void {
    if (!this.options.raw) process.stdout.write(`${styleText("gray", text)}\n`);
  }

  blankLine(): void {
    if (!this.options.raw) process.stdout.write("\n");
  }

  private pad(label: string): string {
    return `${label.padEnd(this.width)} | `;
  }

  private highlighted(text: string): string {
    const { highlight } = this.options;
    return highlight ? text.replaceAll(highlight, () => styleText("inverse", highlight)) : text;
  }
}

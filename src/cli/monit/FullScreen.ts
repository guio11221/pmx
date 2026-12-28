import { emitKeypressEvents } from "node:readline";

const ENTER = "\x1b[?1049h\x1b[?25l"; // Tela alternativa, sem cursor.
const LEAVE = "\x1b[?25h\x1b[?1049l";

/** Ocupa a tela inteira do terminal e devolve o conteúdo anterior ao sair. */
export class FullScreen {
  private readonly onKey: (key: string) => void;
  private readonly onResize: () => void;

  constructor(handlers: { onKey: (key: string) => void; onResize: () => void }) {
    this.onKey = handlers.onKey;
    this.onResize = handlers.onResize;
  }

  get columns(): number {
    return process.stdout.columns;
  }

  get rows(): number {
    return process.stdout.rows;
  }

  open(): void {
    if (!process.stdin.isTTY || !process.stdout.isTTY) throw new Error("O monit precisa de um terminal interativo. Use: pmx list");
    process.stdout.write(ENTER);
    emitKeypressEvents(process.stdin);
    process.stdin.setRawMode(true);
    process.stdin.on("keypress", this.handleKey);
    process.stdin.resume();
    process.stdout.on("resize", this.onResize);
  }

  close(): void {
    process.stdin.off("keypress", this.handleKey);
    process.stdin.setRawMode(false);
    process.stdin.pause();
    process.stdout.off("resize", this.onResize);
    process.stdout.write(LEAVE);
  }

  /** Reescreve linha a linha, sem limpar a tela antes, para não piscar. */
  draw(lines: string[]): void {
    process.stdout.write("\x1b[H" + lines.map((line) => `${line}\x1b[K`).join("\r\n") + "\x1b[J");
  }

  private readonly handleKey = (_text: string, key: { name?: string; ctrl?: boolean }): void => {
    // Em modo bruto, o terminal não transforma Ctrl+C em interrupção.
    this.onKey(key.ctrl && key.name === "c" ? "q" : (key.name ?? ""));
  };
}

import { emitKeypressEvents } from "node:readline";

const ENTER = "\x1b[?1049h\x1b[?25l\x1b[?7l"; // Tela alternativa, sem cursor nem quebra automática de linha.
const LEAVE = "\x1b[?7h\x1b[?25h\x1b[?1049l";
/** O terminal só mostra o quadro quando ele está completo. */
const BEGIN_FRAME = "\x1b[?2026h\x1b[H";
const END_FRAME = "\x1b[?2026l";

export interface Key {
  /** Como "up" ou "pageup". Para letras e símbolos, use `text`, que diferencia maiúsculas. */
  name: string;
  /** O caractere digitado, se a tecla escreve algum. */
  text: string;
  /** Ctrl+C: em modo bruto, o terminal não o transforma em interrupção. */
  interrupt: boolean;
}

/** Ocupa a tela inteira do terminal e devolve o conteúdo anterior ao sair. */
export class FullScreen {
  private readonly onKey: (key: Key) => void;
  private readonly onResize: () => void;

  constructor(handlers: { onKey: (key: Key) => void; onResize: () => void }) {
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

  /** Escreve por cima, sem limpar antes, para não piscar. As linhas precisam ocupar a tela toda. */
  draw(lines: string[]): void {
    process.stdout.write(BEGIN_FRAME + lines.join("\r\n") + END_FRAME);
  }

  private readonly handleKey = (text: string | undefined, key: { name?: string; ctrl?: boolean; meta?: boolean }): void => {
    const writes = text && !key.ctrl && !key.meta && !/\p{Cc}/u.test(text);
    this.onKey({ name: key.name ?? "", text: writes ? text : "", interrupt: key.ctrl === true && key.name === "c" });
  };
}

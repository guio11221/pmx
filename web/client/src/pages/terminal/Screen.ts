import "@xterm/xterm/css/xterm.css";
import { FitAddon } from "@xterm/addon-fit";
import { Terminal } from "@xterm/xterm";

/** As cores do painel, para o terminal não parecer de outro lugar. */
const THEME = {
  background: "#0f1720", foreground: "#d7e0e8", cursor: "#20cfa0", cursorAccent: "#0f1720", selectionBackground: "#2f5f86",
  black: "#1c2530", red: "#ff7391", green: "#20cfa0", yellow: "#f5a64a", blue: "#4fb8ff", magenta: "#c79bff", cyan: "#4fd6e0", white: "#d7e0e8",
  brightBlack: "#6d8093", brightRed: "#ff9db1", brightGreen: "#6eecc9", brightYellow: "#ffc67d", brightBlue: "#8ad0ff", brightMagenta: "#dcc2ff", brightCyan: "#8ce9f0", brightWhite: "#ffffff",
};
const FONT = '"Cascadia Mono", "JetBrains Mono", Consolas, "DejaVu Sans Mono", ui-monospace, monospace';

export interface ScreenEvents {
  onInput: (data: string) => void;
  onResize: (cols: number, rows: number) => void;
  onTitle: (title: string) => void;
  /** Desenhou esta quantidade. */
  onRead: (count: number) => void;
}

/** O emulador de terminal na página. Continua vivo, com o que já foi escrito, mesmo sem aparecer. */
export class Screen {
  readonly terminal: Terminal;
  private readonly fitter = new FitAddon();
  private readonly element = document.createElement("div");
  private readonly events: ScreenEvents;
  private styles: CSSStyleSheet[] = [];
  private replaying = false;

  constructor(fontSize: number, events: ScreenEvents) {
    this.events = events;
    this.terminal = new Terminal({ theme: THEME, fontFamily: FONT, fontSize, lineHeight: 1.2, cursorBlink: true, scrollback: 10_000, macOptionIsMeta: true });
    this.element.className = "term-host";
    this.terminal.loadAddon(this.fitter);
    // Ao mostrar de novo o que já passou, o emulador responderia a perguntas antigas, e isso cairia no shell como se fosse digitado.
    this.terminal.onData((data) => !this.replaying && events.onInput(data));
    this.terminal.onResize(({ cols, rows }) => events.onResize(cols, rows));
    this.terminal.onTitleChange(events.onTitle);
    this.terminal.attachCustomKeyEventHandler((event) => this.isForShell(event));
  }

  show(container: HTMLElement): void {
    container.append(this.element);
    if (!this.terminal.element) this.styles = adoptStyles(() => this.terminal.open(this.element));
    this.fit();
  }

  hide(): void {
    this.element.remove();
  }

  /** Ajusta as linhas e colunas ao espaço que há. */
  fit(): void {
    if (this.element.clientWidth && this.element.clientHeight) this.fitter.fit();
  }

  write(data: string, reset: boolean): void {
    if (reset) {
      this.terminal.reset();
      this.replaying = true;
    }
    this.terminal.write(data, () => {
      if (reset) this.replaying = false;
      if (data) this.events.onRead(data.length);
    });
  }

  setFontSize(size: number): void {
    this.terminal.options.fontSize = size;
    this.fit();
  }

  dispose(): void {
    this.terminal.dispose();
    this.element.remove();
    document.adoptedStyleSheets = document.adoptedStyleSheets.filter((sheet) => !this.styles.includes(sheet));
  }

  /** Copiar e colar ficam com o navegador. Sem nada selecionado, o Ctrl+C interrompe, como sempre. */
  private isForShell(event: KeyboardEvent): boolean {
    if (!(event.ctrlKey || event.metaKey) || event.altKey) return true;
    const key = event.key.toLowerCase();
    if (key === "v") return false;
    if (key === "c" && this.terminal.hasSelection()) {
      if (event.type === "keydown") setTimeout(() => this.terminal.clearSelection());
      return false;
    }
    return true;
  }
}

/**
 * O emulador cria os estilos dele em elementos <style>, que a proteção da página bloqueia.
 * Só enquanto ele abre, recebe no lugar deles um elemento que escreve em folhas de estilo da própria página, que são permitidas.
 */
function adoptStyles(open: () => void): CSSStyleSheet[] {
  const sheets: CSSStyleSheet[] = [];
  const create = document.createElement;
  document.createElement = function (this: Document, name: string, options?: ElementCreationOptions) {
    const element = create.call(document, name === "style" ? "template" : name, options);
    if (name === "style") {
      const sheet = new CSSStyleSheet();
      sheets.push(sheet);
      Object.defineProperty(element, "textContent", { set: (text: string) => sheet.replaceSync(text) });
    }
    return element;
  } as typeof document.createElement;
  try {
    open();
  } finally {
    document.createElement = create;
  }
  document.adoptedStyleSheets = [...document.adoptedStyleSheets, ...sheets];
  return sheets;
}

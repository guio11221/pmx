import "@xterm/xterm/css/xterm.css";
import { FitAddon } from "@xterm/addon-fit";
import { SearchAddon } from "@xterm/addon-search";
import { WebLinksAddon } from "@xterm/addon-web-links";
import { Terminal, type ITerminalOptions } from "@xterm/xterm";
import { copyText } from "@/lib/copy.ts";
import { pastedLines } from "@/lib/terminal.ts";
import { fontFamily, LINE_HEIGHT, mix, THEMES, type TerminalLook } from "@/lib/terminalLook.ts";

const LINK_HINT = `${/Mac/.test(navigator.userAgent) ? "Cmd" : "Ctrl"} e clique para abrir`;

/** A aparência escolhida, como o emulador a entende. */
function optionsOf({ theme, font, fontSize, spacing, cursor, blink }: TerminalLook): ITerminalOptions {
  const { background, foreground, accent, selection, light, colors } = THEMES[theme];
  return {
    theme: { ...colors, background, foreground, cursor: accent, cursorAccent: background, selectionBackground: selection, scrollbarSliderBackground: `${foreground}26`, scrollbarSliderHoverBackground: `${foreground}40`, scrollbarSliderActiveBackground: `${foreground}59` },
    fontFamily: fontFamily(font), fontSize, lineHeight: LINE_HEIGHT[spacing], cursorStyle: cursor, cursorWidth: 2, cursorBlink: blink, cursorInactiveStyle: "outline",
    // Muitos programas escrevem em branco ou amarelo, contando com um fundo escuro.
    minimumContrastRatio: light ? 4.5 : 1,
  };
}

export type Shortcut = "find" | "split" | "previous" | "next" | "commands";
const SHORTCUTS: Record<string, Shortcut> = { KeyF: "find", KeyD: "split", KeyS: "commands", ArrowLeft: "previous", ArrowRight: "next" };

/** `current` conta do zero, e é -1 se há achados demais para numerar. */
export interface FoundInfo {
  current: number;
  total: number;
}

export interface ScreenEvents {
  onInput: (data: string) => void;
  onResize: (cols: number, rows: number) => void;
  onTitle: (title: string) => void;
  onFocus: () => void;
  onShortcut: (shortcut: Shortcut) => void;
  /** Várias linhas coladas em um shell que rodaria uma a uma. Devolve se pode. */
  onRiskyPaste: (lines: string[]) => Promise<boolean>;
  /** Desenhou esta quantidade. */
  onRead: (count: number) => void;
}

/** O emulador de terminal na página. Continua vivo, com o que já foi escrito, mesmo sem aparecer. */
export class Screen {
  readonly terminal: Terminal;
  private readonly fitter = new FitAddon();
  private readonly searcher = new SearchAddon();
  private readonly element = document.createElement("div");
  private readonly events: ScreenEvents;
  private styles: CSSStyleSheet[] = [];
  private replaying = false;
  private look: TerminalLook;

  constructor(look: TerminalLook, events: ScreenEvents) {
    this.events = events;
    this.look = look;
    this.terminal = new Terminal({ ...optionsOf(look), scrollback: 10_000, macOptionIsMeta: true, rightClickSelectsWord: false, allowProposedApi: true,
      // Um link que o programa manda pronto pode mostrar um texto e levar a outro lugar, então o destino aparece antes.
      linkHandler: { activate: openLink, hover: (_, url) => this.hint(`${url}\n${LINK_HINT}`), leave: () => this.hint("") } });
    this.element.className = "term-host";
    this.terminal.loadAddon(this.fitter);
    this.terminal.loadAddon(this.searcher);
    this.terminal.loadAddon(new WebLinksAddon(openLink, { hover: () => this.hint(LINK_HINT), leave: () => this.hint("") }));
    this.element.addEventListener("focusin", events.onFocus);
    this.element.addEventListener("paste", (event) => this.onPaste(event), true);
    // Ao mostrar de novo o que já passou, o emulador responderia a perguntas antigas, e isso cairia no shell como se fosse digitado.
    this.terminal.onData((data) => !this.replaying && events.onInput(data));
    this.terminal.onResize(({ cols, rows }) => events.onResize(cols, rows));
    this.terminal.onTitleChange(events.onTitle);
    this.terminal.attachCustomKeyEventHandler((event) => this.isForShell(event));
  }

  show(container: HTMLElement): void {
    container.append(this.element);
    if (!this.terminal.element) {
      this.styles = adoptStyles(() => this.terminal.open(this.element));
      allowColors(this.terminal);
    }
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

  /** Escreve como se fosse colado, sem apertar Enter. */
  paste(text: string): void {
    this.terminal.paste(text);
    this.terminal.focus();
  }

  /** Uma tecla que o teclado do celular não tem. Programas de tela cheia, como o vim, esperam outra forma das setas. */
  press(key: string): void {
    this.terminal.input(this.terminal.modes.applicationCursorKeysMode ? key.replace(/^\x1b\[(?=[A-D]$)/, "\x1bO") : key);
  }

  find(text: string, { matchCase = false, back = true, typing = false }: { matchCase?: boolean; back?: boolean; typing?: boolean }): void {
    if (!text) {
      this.searcher.clearDecorations();
      if (this.terminal.hasSelection()) this.terminal.clearSelection();
      return;
    }
    const { background, colors } = THEMES[this.look.theme];
    // A que está escolhida é a mais forte.
    const decorations = { matchBackground: mix(colors.yellow, background, 0.3), activeMatchBackground: mix(colors.yellow, background, 0.6), matchOverviewRuler: colors.yellow, activeMatchColorOverviewRuler: colors.brightWhite };
    const options = { caseSensitive: matchCase, decorations };
    // Do fim para o começo: o que interessa costuma ser o mais recente.
    if (typing) this.terminal.clearSelection();
    if (back) this.searcher.findPrevious(text, options);
    else this.searcher.findNext(text, options);
  }

  onFound(listener: (info: FoundInfo) => void): () => void {
    const { dispose } = this.searcher.onDidChangeResults(({ resultIndex, resultCount }) => listener({ current: resultIndex, total: resultCount }));
    return dispose;
  }

  clear(): void {
    this.terminal.clear();
    this.terminal.focus();
  }

  /** Tudo o que ainda dá para rolar, com as linhas quebradas pela largura de volta em uma só. */
  text(): string {
    const { normal } = this.terminal.buffer;
    const lines: string[] = [];
    for (let i = 0; i < normal.length; i++) {
      const line = normal.getLine(i)!;
      const joined = normal.getLine(i + 1)?.isWrapped === true;
      const text = line.translateToString(!joined);
      if (line.isWrapped && lines.length) lines[lines.length - 1] += text;
      else lines.push(text);
    }
    return `${lines.join("\n").trimEnd()}\n`;
  }

  setLook(look: TerminalLook): void {
    this.look = look;
    Object.assign(this.terminal.options, optionsOf(look));
    this.fit();
  }

  dispose(): void {
    this.terminal.dispose();
    this.element.remove();
    document.adoptedStyleSheets = document.adoptedStyleSheets.filter((sheet) => !this.styles.includes(sheet));
  }

  private hint(text: string): void {
    this.element.title = text;
  }

  /** Um shell que entende colagens espera o Enter. Os outros rodariam cada linha na hora. */
  private onPaste(event: ClipboardEvent): void {
    const text = event.clipboardData?.getData("text/plain") ?? "";
    const lines = this.terminal.modes.bracketedPasteMode ? [] : pastedLines(text);
    if (!lines.length) return;
    event.preventDefault();
    event.stopPropagation();
    void this.events.onRiskyPaste(lines).then((allowed) => {
      if (allowed) this.paste(text);
      else this.terminal.focus();
    });
  }

  /** Copiar e colar ficam com o navegador. Sem nada selecionado, o Ctrl+C interrompe, como sempre. */
  private isForShell(event: KeyboardEvent): boolean {
    if (!(event.ctrlKey || event.metaKey) || event.altKey) return true;
    const key = event.key.toLowerCase();
    if (event.shiftKey) {
      const shortcut = SHORTCUTS[event.code];
      const copies = key === "c" && this.terminal.hasSelection();
      if (!shortcut && !copies) return key !== "v";
      event.preventDefault();
      if (event.type !== "keydown") return false;
      if (copies) void copyText(this.terminal.getSelection());
      else this.events.onShortcut(shortcut!);
      return false;
    }
    if (key === "v") return false;
    if (key === "c" && this.terminal.hasSelection()) {
      if (event.type === "keydown") setTimeout(() => this.terminal.clearSelection());
      return false;
    }
    return true;
  }
}

/** Só com Ctrl: um clique perdido não pode abrir um endereço que um programa escreveu. No toque, não há essa tecla. */
function openLink(event: MouseEvent, url: string): void {
  if (!event.ctrlKey && !event.metaKey && matchMedia("(hover: hover)").matches) return;
  if (/^https?:/i.test(url)) open(url, "_blank", "noopener,noreferrer");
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

/**
 * As cores de 24 bits e as da busca vão no atributo style de cada trecho, que também é bloqueado, e o emulador não dá
 * uma forma pública de mudar isso. Se uma versão nova mudar este nome por dentro, só essas cores se perdem.
 */
function allowColors(terminal: Terminal): void {
  const rows = (terminal as unknown as { _core?: { _renderService?: { _renderer?: { value?: { _rowFactory?: { _addStyle: (element: HTMLElement, style: string) => void } } } } } })._core?._renderService?._renderer?.value?._rowFactory;
  if (rows) rows._addStyle = (element, style) => { element.style.cssText += `;${style}`; };
}

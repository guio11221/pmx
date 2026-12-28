/** Um erro com a pilha de chamadas, como o app o escreveu no log. */
export interface FoundError {
  title: string;
  /** "arquivo:linha" do primeiro trecho que é do próprio app. */
  source?: string;
  stack: string;
  /** Linhas que vieram logo antes. */
  before: string[];
}

const BEFORE_LINES = 20;
const MAX_STACK_LINES = 60;
/** Entre o nome do erro e a pilha cabem mensagens de várias linhas. */
const MAX_MESSAGE_LINES = 10;
const FRAME = /^\s+at \S/;
const PYTHON_START = "Traceback (most recent call last):";
const ERROR_NAME = /(?:^|\s)([\w$.]*(?:Error|Exception)(?: \[\w+\])?(?::.*)?)$/;

interface Block {
  python: boolean;
  title: string;
  lines: string[];
  before: string[];
}

/**
 * Acha erros em um log, linha a linha: pilhas do Node, .NET e Java ("   at ...") e do Python.
 * Cada arquivo de log precisa do seu, porque uma pilha pode chegar em pedaços.
 */
export class ErrorFinder {
  private recent: string[] = [];
  private block: Block | undefined;

  push(lines: string[]): FoundError[] {
    return lines.flatMap((line) => this.next(line));
  }

  /** O app parou de escrever: o que está aberto terminou. */
  flush(): FoundError[] {
    const { block } = this;
    this.block = undefined;
    if (!block?.title) return [];
    return [{ title: block.title.trim(), source: findSource(block), stack: block.lines.join("\n"), before: block.before }];
  }

  private next(line: string): FoundError[] {
    if (this.block) {
      if (/^\s+\S/.test(line) || /^(Caused by|\})/.test(line)) {
        if (this.block.lines.length < MAX_STACK_LINES) this.block.lines.push(line);
        return [];
      }
      if (this.block.python && !this.block.title && line) {
        this.block.title = line;
        this.block.lines.push(line);
        return this.flush();
      }
      return [...this.flush(), ...this.next(line)];
    }
    if (line === PYTHON_START) this.block = { python: true, title: "", lines: [line], before: this.takeRecent() };
    else if (FRAME.test(line)) this.startAt(line);
    else this.recent = [...this.recent, line].slice(-BEFORE_LINES - MAX_MESSAGE_LINES);
    return [];
  }

  /** A pilha começou; a mensagem do erro está nas linhas de cima. */
  private startAt(frame: string): void {
    const recent = this.takeRecent();
    const oldest = Math.max(0, recent.length - MAX_MESSAGE_LINES);
    let index = recent.findLastIndex((line, i) => i >= oldest && ERROR_NAME.test(line));
    if (index < 0) index = recent.findLastIndex((line) => line.trim() !== "");
    if (index < 0) return; // Uma pilha sem mensagem não diz o que houve.
    const header = recent[index]!;
    const title = ERROR_NAME.exec(header)?.[1] ?? header;
    this.block = { python: false, title, lines: [...recent.slice(index), frame], before: recent.slice(0, index).slice(-BEFORE_LINES) };
  }

  private takeRecent(): string[] {
    const { recent } = this;
    this.recent = [];
    return recent;
  }
}

function findSource({ python, lines }: Block): string | undefined {
  const sources = lines.flatMap((line) => (python ? pythonSource(line) : frameSource(line)) ?? []);
  if (python) return sources.at(-1); // No Python, o ponto da falha vem por último.
  return sources.find((s) => !s.startsWith("node:") && !s.includes("node_modules")) ?? sources[0];
}

function frameSource(line: string): string | undefined {
  if (!FRAME.test(line)) return undefined;
  const dotnet = / in (.+):line (\d+)/.exec(line);
  if (dotnet) return `${dotnet[1]}:${dotnet[2]}`;
  // O Node abre uma chave no fim da pilha quando o erro tem outros campos.
  const text = line.replace(/\s*\{?\s*$/, "");
  const place = /\(([^()]+:\d+)\)$/.exec(text)?.[1] ?? /^\s+at (?:async )?(\S.*:\d+)$/.exec(text)?.[1];
  // Fica a linha, e não a coluna.
  return place?.replace(/^file:\/\/\/?/, "").replace(/(:\d+):\d+$/, "$1");
}

function pythonSource(line: string): string | undefined {
  const match = /^\s+File "(.+)", line (\d+)/.exec(line);
  return match ? `${match[1]}:${match[2]}` : undefined;
}

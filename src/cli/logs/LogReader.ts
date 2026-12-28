import fs from "node:fs";
import { StringDecoder } from "node:string_decoder";

const TAIL_CHUNK = 64 * 1024;
const FOLLOW_CHUNK = 1024 * 1024;
const NEWLINE = 10;

/** Lê as linhas de um arquivo de log, a partir do fim e depois conforme ele cresce. */
export class LogReader {
  readonly file: string;
  private position = 0;
  /** Começo de uma linha que o app ainda não terminou de escrever. */
  private partial = "";
  /** Uma leitura pode cortar um caractere acentuado ao meio; o decoder guarda o pedaço. */
  private readonly decoder = new StringDecoder("utf8");

  constructor(file: string) {
    this.file = file;
  }

  /** Quando o arquivo mudou pela última vez; 0 se ele não existe. */
  get modifiedAt(): number {
    return fs.statSync(this.file, { throwIfNoEntry: false })?.mtimeMs ?? 0;
  }

  /** Em que byte do arquivo termina a última linha completa já lida. */
  get end(): number {
    return this.position - Buffer.byteLength(this.partial);
  }

  /** As últimas `count` linhas completas. Se o log acabou de ser rotacionado, o resto vem da última cópia. */
  tail(count: number): string[] {
    const lines = this.tailOfFile(count);
    if (lines.length >= count) return lines;
    const copy = new LogReader(`${this.file}.1`);
    return [...copy.tailOfFile(count - lines.length), ...copy.flush(), ...lines].slice(-count);
  }

  /** Lê de trás para frente, sem carregar o arquivo todo. */
  private tailOfFile(count: number): string[] {
    if (!fs.existsSync(this.file)) return [];
    const fd = fs.openSync(this.file, "r");
    try {
      let start = (this.position = fs.fstatSync(fd).size);
      let content = Buffer.alloc(0);
      let lineBreaks = 0;
      while (start > 0 && lineBreaks <= count) {
        const chunk = Buffer.alloc(Math.min(TAIL_CHUNK, start));
        start -= chunk.length;
        fs.readSync(fd, chunk, 0, chunk.length, start);
        lineBreaks += chunk.reduce((n, byte) => n + (byte === NEWLINE ? 1 : 0), 0);
        content = Buffer.concat([chunk, content]);
      }
      const lines = this.splitLines(this.decoder.write(content));
      return count ? lines.slice(-count) : [];
    } finally {
      fs.closeSync(fd);
    }
  }

  /** As linhas escritas desde a última leitura. */
  readNew(): string[] {
    const size = fs.statSync(this.file, { throwIfNoEntry: false })?.size ?? 0;
    if (size < this.position) this.position = 0; // O log foi rotacionado.
    if (size === this.position) return [];
    const fd = fs.openSync(this.file, "r");
    try {
      const chunk = Buffer.alloc(Math.min(size - this.position, FOLLOW_CHUNK));
      const length = fs.readSync(fd, chunk, 0, chunk.length, this.position);
      this.position += length;
      return this.splitLines(this.decoder.write(chunk.subarray(0, length)));
    } finally {
      fs.closeSync(fd);
    }
  }

  /** Devolve a linha incompleta do final, para quem não vai continuar lendo. */
  flush(): string[] {
    const rest = this.partial;
    this.partial = "";
    return rest ? [rest] : [];
  }

  private splitLines(text: string): string[] {
    const lines = (this.partial + text).split("\n");
    this.partial = lines.pop()!;
    return lines.map((line) => (line.endsWith("\r") ? line.slice(0, -1) : line));
  }
}

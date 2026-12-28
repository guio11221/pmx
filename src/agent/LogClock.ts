import fs from "node:fs";

const LOOK_MS = 1000;
/** Cerca de uma hora de um app que escreve sem parar, ou dias de um mais quieto. */
const MAX_MARKS = 4000;

/** Até onde o arquivo ia em um horário. */
interface Mark {
  size: number;
  /** 0: escrito antes de alguém olhar. */
  at: number;
}

/**
 * Lembra quando cada trecho dos logs foi escrito. O app escreve direto no arquivo, sem
 * horário, e sem isto não haveria como pôr em ordem as linhas antigas de apps diferentes.
 */
export class LogClock {
  private readonly marks = new Map<string, Mark[]>();

  start(files: () => string[]): void {
    setInterval(() => this.look(files()), LOOK_MS).unref();
  }

  look(files: string[], now = Date.now()): void {
    const first = !this.marks.size;
    for (const file of files) {
      const size = fs.statSync(file, { throwIfNoEntry: false })?.size ?? 0;
      const marks = this.marks.get(file);
      const last = marks?.at(-1);
      // Menor que antes: o log foi rotacionado ou limpo, e tudo o que há nele é novo.
      if (!marks || size < last!.size) this.marks.set(file, [{ size, at: first ? 0 : now }]);
      else if (size > last!.size) {
        marks.push({ size, at: now });
        if (marks.length > MAX_MARKS) {
          marks.shift();
          marks[0]!.at = 0;
        }
      }
    }
    for (const file of this.marks.keys()) if (!files.includes(file)) this.marks.delete(file);
  }

  /** O horário de cada linha, que termina no byte `end` do arquivo. Ausente se ninguém viu. */
  timesOf(file: string, lines: string[], end: number, now = Date.now()): Array<number | undefined> {
    const marks = this.marks.get(file) ?? [];
    let i = marks.length - 1;
    let offset = end;
    return lines.toReversed().map((line) => {
      while (i > 0 && marks[i - 1]!.size >= offset) i--;
      // Negativo: a linha veio da cópia de um log já rotacionado.
      const mark = offset > 0 ? marks[i] : undefined;
      const at = mark && offset > mark.size ? now : mark?.at;
      offset -= Buffer.byteLength(line) + 1;
      return at || undefined;
    }).reverse();
  }
}

import fs from "node:fs";
import path from "node:path";

/** Erros do Windows quando outro programa segura o arquivo por um instante. */
const BUSY_CODES = new Set(["EPERM", "EACCES", "EBUSY"]);
const RENAME_ATTEMPTS = 10;
const RENAME_WAIT_MS = 20;

/** Lê e grava um arquivo JSON sem nunca deixá-lo pela metade. */
export class JsonFile {
  readonly path: string;

  constructor(filePath: string) {
    this.path = filePath;
  }

  /** Devolve `undefined` se o arquivo não existe. */
  read(): unknown {
    let text: string;
    try {
      text = fs.readFileSync(this.path, "utf8");
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === "ENOENT") return undefined;
      throw e;
    }
    try {
      // Alguns editores do Windows gravam um BOM no início, que o JSON.parse não aceita.
      return JSON.parse(text.replace(/^\uFEFF/, ""));
    } catch (e) {
      throw new Error(`JSON inválido em ${this.path}: ${(e as Error).message}`);
    }
  }

  /** Grava num temporário e renomeia: se o PC desligar no meio, o arquivo antigo continua inteiro. */
  write(data: unknown): void {
    fs.mkdirSync(path.dirname(this.path), { recursive: true });
    const temp = `${this.path}.${process.pid}.tmp`;
    const fd = fs.openSync(temp, "w");
    try {
      fs.writeFileSync(fd, JSON.stringify(data, null, 2) + "\n");
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    this.replaceWith(temp);
  }

  /** Antivírus e editores podem segurar o destino por um instante, então insiste um pouco. */
  private replaceWith(temp: string): void {
    for (let attempt = 1; ; attempt++) {
      try {
        fs.renameSync(temp, this.path);
        return;
      } catch (e) {
        const busy = BUSY_CODES.has((e as NodeJS.ErrnoException).code ?? "");
        if (!busy || attempt === RENAME_ATTEMPTS) throw e;
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, RENAME_WAIT_MS);
      }
    }
  }
}

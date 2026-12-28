import fs from "node:fs";
import path from "node:path";

const MAX_BYTES = 10 * 1024 * 1024;
const BACKUPS = 5;
const DAY_MS = 24 * 60 * 60 * 1000;
/** Por quanto tempo uma cópia fica guardada. */
const KEEP_MS = 90 * DAY_MS;
/** As linhas não têm data, então um arquivo não pode juntar mais tempo que isto. */
const MAX_SPAN_MS = 30 * DAY_MS;

export interface RotationLimits {
  maxBytes?: number;
  backups?: number;
}

/** Um arquivo que só cresce no fim e é rotacionado quando passa do limite. */
export class LogFile {
  readonly path: string;
  private readonly maxBytes: number;
  private readonly backups: number;

  constructor(filePath: string, limits: RotationLimits = {}) {
    this.path = filePath;
    this.maxBytes = limits.maxBytes ?? MAX_BYTES;
    this.backups = limits.backups ?? BACKUPS;
  }

  /** Abre em modo append, para ser entregue como stdout ou stderr do app. Quem abre fecha. */
  open(): number {
    fs.mkdirSync(path.dirname(this.path), { recursive: true });
    return fs.openSync(this.path, "a");
  }

  append(text: string): void {
    fs.mkdirSync(path.dirname(this.path), { recursive: true });
    fs.appendFileSync(this.path, text);
  }

  /** Esvazia o log e apaga as cópias antigas. O app pode continuar escrevendo nele. */
  clear(): void {
    if (fs.existsSync(this.path)) fs.truncateSync(this.path, 0);
    for (let i = 1; i <= this.backups; i++) fs.rmSync(this.backup(i), { force: true });
  }

  /**
   * Se passou do limite, guarda uma cópia e esvazia o arquivo.
   *
   * Copia em vez de renomear porque o app mantém o arquivo aberto: com um rename, ele
   * continuaria escrevendo no arquivo antigo.
   */
  rotateIfNeeded(): boolean {
    const size = fs.statSync(this.path, { throwIfNoEntry: false })?.size ?? 0;
    if (size <= this.maxBytes) return false;
    this.rotate();
    return true;
  }

  /**
   * Apaga o que passou do prazo. Um arquivo com mais de um mês de linhas vira uma cópia,
   * e cada cópia é apagada inteira, três meses depois de feita.
   */
  expire(now = Date.now()): void {
    for (let i = 1; i <= this.backups; i++) {
      const copy = fs.statSync(this.backup(i), { throwIfNoEntry: false });
      if (copy && copy.mtimeMs < now - KEEP_MS) fs.rmSync(this.backup(i), { force: true });
    }
    const live = fs.statSync(this.path, { throwIfNoEntry: false });
    if (!live?.size) return;
    if (live.mtimeMs < now - KEEP_MS) return fs.truncateSync(this.path, 0);
    // O arquivo atual começa quando a última cópia foi feita.
    const startedAt = fs.statSync(this.backup(1), { throwIfNoEntry: false })?.mtimeMs ?? live.birthtimeMs;
    if (startedAt < now - MAX_SPAN_MS) this.rotate(now);
  }

  private rotate(now = Date.now()): void {
    fs.rmSync(this.backup(this.backups), { force: true });
    for (let i = this.backups - 1; i >= 1; i--) {
      if (fs.existsSync(this.backup(i))) fs.renameSync(this.backup(i), this.backup(i + 1));
    }
    fs.copyFileSync(this.path, this.backup(1));
    // No Windows a cópia herda a data do original, e o prazo conta de quando ela foi feita.
    fs.utimesSync(this.backup(1), now / 1000, now / 1000);
    fs.truncateSync(this.path, 0);
  }

  private backup(index: number): string {
    return `${this.path}.${index}`;
  }
}

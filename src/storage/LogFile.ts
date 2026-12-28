import fs from "node:fs";
import path from "node:path";

const MAX_BYTES = 10 * 1024 * 1024;
const BACKUPS = 5;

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

    fs.rmSync(this.backup(this.backups), { force: true });
    for (let i = this.backups - 1; i >= 1; i--) {
      if (fs.existsSync(this.backup(i))) fs.renameSync(this.backup(i), this.backup(i + 1));
    }
    fs.copyFileSync(this.path, this.backup(1));
    fs.truncateSync(this.path, 0);
    return true;
  }

  private backup(index: number): string {
    return `${this.path}.${index}`;
  }
}

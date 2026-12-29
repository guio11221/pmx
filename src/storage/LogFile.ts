import fs from "node:fs";
import path from "node:path";

const MAX_BYTES = 10 * 1024 * 1024;
const BACKUPS = 5;
const DAY_MS = 24 * 60 * 60 * 1000;
/** Por quantos dias uma cópia fica guardada. */
const KEEP_DAYS = 90;
/** As linhas não têm data, então um arquivo não pode juntar mais tempo que isto. */
const MAX_SPAN_DAYS = 30;
/** O máximo que alguém pode ter escolhido, para achar as cópias que sobraram depois de diminuir. */
const MOST_BACKUPS = 20;

export interface RotationLimits {
  maxBytes?: number;
  backups?: number;
  days?: number;
}

/** Um arquivo que só cresce no fim e é rotacionado quando passa do limite. */
export class LogFile {
  readonly path: string;
  private readonly limits: () => RotationLimits;

  /** Os limites podem mudar com o app rodando, e aí vêm de uma função. */
  constructor(filePath: string, limits: RotationLimits | (() => RotationLimits) = {}) {
    this.path = filePath;
    this.limits = typeof limits === "function" ? limits : () => limits;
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
    for (let i = 1; i <= Math.max(this.backups, MOST_BACKUPS); i++) fs.rmSync(this.backup(i), { force: true });
  }

  /**
   * Se passou do limite, guarda uma cópia e esvazia o arquivo.
   *
   * Copia em vez de renomear porque o app mantém o arquivo aberto: com um rename, ele
   * continuaria escrevendo no arquivo antigo.
   */
  rotateIfNeeded(): boolean {
    const size = fs.statSync(this.path, { throwIfNoEntry: false })?.size ?? 0;
    if (size <= (this.limits().maxBytes ?? MAX_BYTES)) return false;
    this.rotate();
    return true;
  }

  /**
   * Apaga o que passou do prazo ou da quantidade. Um arquivo com mais de um mês de linhas vira uma
   * cópia, e cada cópia é apagada inteira, três meses depois de feita ou no prazo que a pessoa escolheu.
   */
  expire(now = Date.now()): void {
    const days = this.limits().days ?? KEEP_DAYS;
    const oldest = now - days * DAY_MS;
    for (let i = this.backups + 1; i <= MOST_BACKUPS; i++) fs.rmSync(this.backup(i), { force: true });
    for (let i = 1; i <= this.backups; i++) {
      const copy = fs.statSync(this.backup(i), { throwIfNoEntry: false });
      if (copy && copy.mtimeMs < oldest) fs.rmSync(this.backup(i), { force: true });
    }
    const live = fs.statSync(this.path, { throwIfNoEntry: false });
    if (!live?.size) return;
    if (live.mtimeMs < oldest) return fs.truncateSync(this.path, 0);
    // O arquivo atual começa quando a última cópia foi feita.
    const startedAt = fs.statSync(this.backup(1), { throwIfNoEntry: false })?.mtimeMs ?? live.birthtimeMs;
    if (startedAt < now - Math.min(MAX_SPAN_DAYS, days) * DAY_MS) this.rotate(now);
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

  private get backups(): number {
    return this.limits().backups ?? BACKUPS;
  }

  private backup(index: number): string {
    return `${this.path}.${index}`;
  }
}

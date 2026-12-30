import type { IdePlace } from "../../shared/ide.ts";
import { hashSecret, randomSecret } from "./secrets.ts";

/** Só o tempo de o navegador chamar a IDE. */
const CODE_MS = 60 * 1000;
/** Quem clica várias vezes não enche a memória. */
const MAX_PER_SESSION = 5;

export interface IdeTarget {
  /** O login de quem clicou. Se ele sair antes de a IDE abrir, o código não vale mais. */
  sessionId: string;
  machineId: string;
  folder: string;
  place?: IdePlace;
}

/** Os códigos dos links que abrem a IDE. Cada um serve uma vez. Ficam na memória: se o painel reiniciar, basta clicar de novo. */
export class IdeCodes {
  /** Do hash ao destino, do mais antigo ao mais novo. */
  private readonly all = new Map<string, IdeTarget & { until: number }>();

  create(target: IdeTarget): string {
    // Todos duram o mesmo, então os vencidos estão sempre no começo.
    for (const [hash, { until }] of this.all) {
      if (until > Date.now()) break;
      this.all.delete(hash);
    }
    const own = [...this.all].filter(([, { sessionId }]) => sessionId === target.sessionId);
    if (own.length >= MAX_PER_SESSION) this.all.delete(own[0]![0]);
    const code = randomSecret();
    this.all.set(hashSecret(code), { ...target, until: Date.now() + CODE_MS });
    return code;
  }

  take(code: string): IdeTarget | undefined {
    const hash = hashSecret(code);
    const found = this.all.get(hash);
    this.all.delete(hash);
    if (!found || found.until <= Date.now()) return undefined;
    const { until: _, ...target } = found;
    return target;
  }
}

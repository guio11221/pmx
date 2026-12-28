/** Rodando por esse tempo, o app é considerado estável e as quedas antigas são perdoadas. */
const STABLE_AFTER_MS = 30_000;
const FIRST_DELAY_MS = 1000;

/**
 * Decide se e quando reiniciar um app que caiu. A espera dobra a cada queda seguida, e depois
 * do limite desiste, para que um app quebrado não fique reiniciando para sempre.
 */
export class RestartPolicy {
  static readonly MAX_ATTEMPTS = 5;
  private failures = 0;

  /** Número da tentativa atual, para exibição. */
  get attempt(): number {
    return this.failures;
  }

  /** A pessoa pediu para iniciar: começa do zero. */
  reset(): void {
    this.failures = 0;
  }

  /** Registra uma queda. Devolve a espera em ms, ou `undefined` para desistir. */
  nextDelay(uptimeMs: number): number | undefined {
    if (uptimeMs >= STABLE_AFTER_MS) this.reset();
    if (this.failures >= RestartPolicy.MAX_ATTEMPTS) return undefined;
    return FIRST_DELAY_MS * 2 ** this.failures++;
  }
}

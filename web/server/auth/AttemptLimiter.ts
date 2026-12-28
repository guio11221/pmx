/** Freia quem tenta adivinhar senhas. Fica na memória: reiniciar o servidor zera a contagem. */
export class AttemptLimiter {
  private readonly max: number;
  private readonly windowMs: number;
  private readonly failures = new Map<string, { count: number; until: number }>();

  constructor(max: number, windowMs: number) {
    this.max = max;
    this.windowMs = windowMs;
  }

  isBlocked(who: string): boolean {
    this.forgetOld();
    return (this.failures.get(who)?.count ?? 0) >= this.max;
  }

  /** Conta antes de conferir a senha, para tentativas simultâneas não passarem todas. */
  count(who: string): void {
    const entry = this.failures.get(who) ?? { count: 0, until: Date.now() + this.windowMs };
    entry.count++;
    this.failures.set(who, entry);
  }

  clear(who: string): void {
    this.failures.delete(who);
  }

  private forgetOld(): void {
    for (const [who, { until }] of this.failures) if (until < Date.now()) this.failures.delete(who);
  }
}

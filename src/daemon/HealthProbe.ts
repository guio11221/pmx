import type { HealthStatus } from "../shared/protocol.ts";

const TIMEOUT_MS = 3000;
/** Uma falha isolada pode ser só um recarregamento do servidor de dev. */
const FAILURES_TO_ALERT = 3;
/** Compilar pela primeira vez demora; até aqui, não responder é normal. */
const STARTUP_GRACE_MS = 60_000;

/**
 * Pergunta ao app se ele está respondendo. Um processo pode estar vivo e travado, e isso
 * não aparece em CPU nem em memória. Cada início do app cria uma sonda nova.
 */
export class HealthProbe {
  readonly url: string;
  private readonly graceMs: number;
  private readonly createdAt = Date.now();
  private current: HealthStatus = "starting";
  private failures = 0;
  private checking = false;

  constructor(url: string, graceMs = STARTUP_GRACE_MS) {
    this.url = url;
    this.graceMs = graceMs;
  }

  get status(): HealthStatus {
    return this.current;
  }

  /** Faz uma checagem. Devolve a nova situação só quando ela muda. */
  async check(): Promise<HealthStatus | undefined> {
    if (this.checking) return undefined; // A anterior ainda espera resposta.
    this.checking = true;
    const previous = this.current;
    try {
      if (await this.responds()) {
        this.failures = 0;
        this.current = "healthy";
      } else if (++this.failures >= FAILURES_TO_ALERT && !this.inGrace) {
        this.current = "unhealthy";
      }
    } finally {
      this.checking = false;
    }
    return this.current === previous ? undefined : this.current;
  }

  private get inGrace(): boolean {
    return this.current === "starting" && Date.now() - this.createdAt < this.graceMs;
  }

  /** Vale qualquer resposta 2xx ou 3xx. */
  private async responds(): Promise<boolean> {
    try {
      const response = await fetch(this.url, { redirect: "manual", signal: AbortSignal.timeout(TIMEOUT_MS) });
      await response.body?.cancel(); // Só o código interessa.
      return response.status >= 200 && response.status < 400;
    } catch {
      return false;
    }
  }
}

import type { MetricSample } from "../shared/protocol.ts";

/** Cinco minutos, com uma amostra a cada 5 segundos. */
const MAX_SAMPLES = 60;
/** O monit lê com mais frequência; sem isso, ele encurtaria o período coberto. */
const MIN_INTERVAL_MS = 4500;

/** Consumo recente de um app. Fica só na memória: serve para ver tendência, não para auditoria. */
export class MetricsHistory {
  private readonly items: MetricSample[] = [];
  private peak = 0;

  get samples(): MetricSample[] {
    return this.items;
  }

  /** Maior uso de memória visto desde que o app iniciou. */
  get peakMemoryBytes(): number {
    return this.peak;
  }

  add(sample: MetricSample): void {
    this.peak = Math.max(this.peak, sample.memoryBytes);
    const last = this.items.at(-1);
    if (last && sample.at - last.at < MIN_INTERVAL_MS) return;
    this.items.push(sample);
    if (this.items.length > MAX_SAMPLES) this.items.shift();
  }
}

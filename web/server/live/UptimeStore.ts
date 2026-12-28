import type { LinkApp } from "../../../src/shared/link.ts";
import type { Database } from "../database.ts";
import type { Recorder } from "./Recorder.ts";

const HOUR_MS = 60 * 60_000;
const FLUSH_MS = 60_000;
/** Sem notícia da máquina por mais tempo, não dá para saber o que houve, e o intervalo não conta. */
const MAX_GAP_MS = 30_000;

type State = "up" | "down";

interface Seen {
  at: number;
  states: Map<string, State>;
}

interface Hour {
  machineId: string;
  key: string;
  at: number;
  up: number;
  down: number;
}

/**
 * Soma quanto tempo cada app ficou no ar e fora dele, por hora. Usa a situação que a máquina envia, e
 * não os eventos: parar um app que já estava em erro, por exemplo, não gera evento nenhum.
 */
export class UptimeStore {
  private readonly db: Database;
  private readonly recorder: Recorder;
  private readonly onError: (error: unknown) => void;
  private readonly seen = new Map<string, Seen>();
  private hours = new Map<string, Hour>();
  private readonly timer: NodeJS.Timeout;

  constructor(db: Database, recorder: Recorder, onError: (error: unknown) => void) {
    this.db = db;
    this.recorder = recorder;
    this.onError = onError;
    this.timer = setInterval(() => void this.flush().catch(onError), FLUSH_MS);
  }

  /** O tempo desde a notícia anterior vai para a situação em que cada app estava nela. */
  add(machineId: string, apps: LinkApp[], now = Date.now()): void {
    const last = this.seen.get(machineId);
    const elapsed = last ? now - last.at : 0;
    if (last && elapsed > 0 && elapsed <= MAX_GAP_MS) {
      const at = Math.floor(last.at / HOUR_MS) * HOUR_MS;
      for (const [key, state] of last.states) {
        const id = `${machineId} ${key} ${at}`;
        const hour = this.hours.get(id) ?? { machineId, key, at, up: 0, down: 0 };
        hour[state] += elapsed / 1000;
        this.hours.set(id, hour);
      }
    }
    this.seen.set(machineId, { at: now, states: new Map(apps.flatMap((app) => { const state = stateOf(app); return state ? [[app.key, state]] : []; })) });
  }

  /** A máquina se desconectou. O que já foi somado continua valendo. */
  disconnected(machineId: string): void {
    this.seen.delete(machineId);
  }

  /** A máquina saiu do painel. */
  forget(machineId: string): void {
    this.seen.delete(machineId);
    for (const [id, hour] of this.hours) if (hour.machineId === machineId) this.hours.delete(id);
  }

  async flush(): Promise<void> {
    const hours = [...this.hours.values()];
    this.hours = new Map();
    for (const { machineId, key, at, up, down } of hours) {
      // Uma máquina removida nesse meio tempo não pode impedir a gravação das outras.
      await this.recorder.appId(machineId, key).then((id) => this.save(id, new Date(at), up, down)).catch(this.onError);
    }
  }

  async close(): Promise<void> {
    clearInterval(this.timer);
    await this.flush().catch(this.onError);
  }

  private async save(appId: string, at: Date, up: number, down: number): Promise<void> {
    await this.db.uptime.upsert({
      where: { appId_at: { appId, at } },
      create: { appId, at, upSeconds: up, downSeconds: down },
      update: { upSeconds: { increment: up }, downSeconds: { increment: down } },
    });
  }
}

/** Parado ou concluído não é uma falha, então não conta. */
function stateOf({ status, health }: LinkApp): State | undefined {
  if (status === "online") return health === "unhealthy" ? "down" : "up";
  return status === "errored" || status === "restarting" ? "down" : undefined;
}

import type { LinkApp, LinkSystem } from "../../../src/shared/link.ts";
import type { AppEvent } from "../../../src/shared/protocol.ts";
import type { Database } from "../database.ts";

const MINUTE_MS = 60_000;
const CLEANUP_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * 60 * MINUTE_MS;
/** O maior período que a página mostra. */
const KEEP_DAYS = 30;

interface Minute {
  machineId: string;
  key: string;
  at: number;
  cpuSum: number;
  cpuMax: number;
  memoryMax: number;
  count: number;
  heapMax?: number;
  loopDelayMax?: number;
  perMinute?: number;
  p95Max?: number;
}

interface MachineMinute {
  machineId: string;
  at: number;
  cpuSum: number;
  cpuMax: number;
  memoryMax: number;
  memoryTotal: number;
  diskMax?: number;
  count: number;
}

const larger = (a: number | undefined, b: number | undefined): number | undefined => (a === undefined || b === undefined ? (a ?? b) : Math.max(a, b));

/** Grava no banco o consumo, resumido por minuto, e os eventos dos apps. */
export class Recorder {
  private readonly db: Database;
  private readonly onError: (error: unknown) => void;
  private readonly minutes = new Map<string, Minute>();
  private readonly machineMinutes = new Map<string, MachineMinute>();
  /** Id no banco de cada app já visto. */
  private readonly appIds = new Map<string, Promise<string>>();
  private readonly timers: NodeJS.Timeout[];

  constructor(db: Database, onError: (error: unknown) => void) {
    this.db = db;
    this.onError = onError;
    this.timers = [
      setInterval(() => void this.flush().catch(onError), MINUTE_MS / 4),
      setInterval(() => void this.cleanUp().catch(onError), CLEANUP_MS),
    ];
    void this.cleanUp().catch(onError);
  }

  /** Junta uma leitura ao minuto dela. Usa o relógio do servidor, igual para todas as máquinas. */
  addUsage(machineId: string, apps: LinkApp[], now = Date.now()): void {
    const at = Math.floor(now / MINUTE_MS) * MINUTE_MS;
    for (const app of apps) {
      if (app.status !== "online") continue;
      const id = `${machineId} ${app.key} ${at}`;
      const minute: Minute = this.minutes.get(id) ?? { machineId, key: app.key, at, cpuSum: 0, cpuMax: 0, memoryMax: 0, count: 0 };
      minute.cpuSum += app.cpuPercent;
      minute.cpuMax = Math.max(minute.cpuMax, app.cpuPercent);
      minute.memoryMax = Math.max(minute.memoryMax, app.memoryBytes);
      minute.count++;
      minute.heapMax = larger(minute.heapMax, app.inside?.heapUsedBytes);
      minute.loopDelayMax = larger(minute.loopDelayMax, app.inside?.loopDelayP95Ms);
      minute.p95Max = larger(minute.p95Max, app.inside?.http?.p95Ms);
      minute.perMinute = app.inside?.http?.perMinute ?? minute.perMinute; // Já é a soma do último minuto.
      this.minutes.set(id, minute);
    }
  }

  /** O mesmo, do computador inteiro. */
  addSystem(machineId: string, system: LinkSystem, now = Date.now()): void {
    const at = Math.floor(now / MINUTE_MS) * MINUTE_MS;
    const id = `${machineId} ${at}`;
    const minute: MachineMinute = this.machineMinutes.get(id) ?? { machineId, at, cpuSum: 0, cpuMax: 0, memoryMax: 0, memoryTotal: 0, count: 0 };
    minute.cpuSum += system.cpuPercent;
    minute.cpuMax = Math.max(minute.cpuMax, system.cpuPercent);
    minute.memoryMax = Math.max(minute.memoryMax, system.memoryBytes);
    minute.memoryTotal = system.totalMemoryBytes;
    minute.count++;
    for (const { usedBytes, totalBytes } of system.disks ?? []) if (totalBytes > 0) minute.diskMax = larger(minute.diskMax, Math.min(100, (usedBytes / totalBytes) * 100));
    this.machineMinutes.set(id, minute);
  }

  /** O agente reenvia os eventos antigos ao reconectar. Devolve só os que ainda não estavam no banco. */
  async addEvents(machineId: string, events: AppEvent[]): Promise<AppEvent[]> {
    const oldest = Date.now() - KEEP_DAYS * DAY_MS;
    const recent = events.filter((event) => event.at > oldest);
    if (!recent.length) return [];
    const data = await Promise.all(
      recent.map(async ({ app, at, type, detail }) => ({ appId: await this.appId(machineId, app), at: new Date(at), type, detail })),
    );
    const added = await this.db.event.createManyAndReturn({ data, skipDuplicates: true, include: { app: true } });
    return added.map(({ app, at, type, detail }) => ({ app: app.key, at: at.getTime(), type: type as AppEvent["type"], detail: detail ?? undefined }));
  }

  /** Grava os minutos que já terminaram ou, ao encerrar, todos. */
  async flush(all = false): Promise<void> {
    await Promise.all([this.flushApps(all), this.flushMachines(all)]);
  }

  private async flushApps(all: boolean): Promise<void> {
    const current = Math.floor(Date.now() / MINUTE_MS) * MINUTE_MS;
    const done = [...this.minutes].filter(([, minute]) => all || minute.at < current);
    if (!done.length) return;
    for (const [id] of done) this.minutes.delete(id);
    const data = await Promise.all(
      done.map(async ([, m]) => ({
        appId: await this.appId(m.machineId, m.key),
        at: new Date(m.at),
        cpuAverage: m.cpuSum / m.count,
        cpuMax: m.cpuMax,
        memoryMax: BigInt(Math.round(m.memoryMax)),
        heapMax: m.heapMax === undefined ? undefined : BigInt(Math.round(m.heapMax)),
        loopDelayMax: m.loopDelayMax,
        perMinute: m.perMinute,
        p95Max: m.p95Max,
      })),
    );
    await this.db.metric.createMany({ data, skipDuplicates: true });
  }

  private async flushMachines(all: boolean): Promise<void> {
    const current = Math.floor(Date.now() / MINUTE_MS) * MINUTE_MS;
    const done = [...this.machineMinutes].filter(([, minute]) => all || minute.at < current);
    if (!done.length) return;
    for (const [id] of done) this.machineMinutes.delete(id);
    const data = done.map(([, m]) => ({
      machineId: m.machineId, at: new Date(m.at), cpuAverage: m.cpuSum / m.count, cpuMax: m.cpuMax,
      memoryMax: BigInt(Math.round(m.memoryMax)), memoryTotal: BigInt(Math.round(m.memoryTotal)), diskMax: m.diskMax,
    }));
    await this.db.machineMetric.createMany({ data, skipDuplicates: true });
  }

  /** Uma máquina removida leva os dados dela junto. */
  forget(machineId: string): void {
    for (const [id, minute] of this.machineMinutes) if (minute.machineId === machineId) this.machineMinutes.delete(id);
    for (const [id, minute] of this.minutes) if (minute.machineId === machineId) this.minutes.delete(id);
    for (const id of this.appIds.keys()) if (id.startsWith(`${machineId} `)) this.appIds.delete(id);
  }

  async close(): Promise<void> {
    this.timers.forEach(clearInterval);
    await this.flush(true).catch(this.onError);
  }

  /** O id do app no banco, criado se for a primeira vez dele. */
  appId(machineId: string, key: string): Promise<string> {
    const id = `${machineId} ${key}`;
    let found = this.appIds.get(id);
    if (!found) {
      found = this.db.app
        .upsert({ where: { machineId_key: { machineId, key } }, create: { machineId, key }, update: {} })
        .then((app) => app.id);
      this.appIds.set(id, found);
      found.catch(() => this.appIds.delete(id)); // A próxima vez tenta de novo.
    }
    return found;
  }

  private async cleanUp(): Promise<void> {
    const at = { lt: new Date(Date.now() - KEEP_DAYS * DAY_MS) };
    await this.db.metric.deleteMany({ where: { at } });
    await this.db.machineMetric.deleteMany({ where: { at } });
    await this.db.uptime.deleteMany({ where: { at } });
    await this.db.event.deleteMany({ where: { at } });
    await this.db.activity.deleteMany({ where: { at } });
    await this.db.release.deleteMany({ where: { at } });
    await this.db.issueHour.deleteMany({ where: { at } });
    await this.db.issue.deleteMany({ where: { lastSeenAt: at } });
  }
}

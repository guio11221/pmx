import type { LinkApp, LinkIssue } from "../../../src/shared/link.ts";
import { MAX_LIMIT_MINUTES, type LimitMetric, type LimitRule, type OverLimit } from "../../shared/api.ts";
import type { Database } from "../database.ts";

const MINUTE_MS = 60_000;
/** Só volta ao normal um pouco abaixo do limite, senão um app bem em cima dele avisaria sem parar. */
const CLEAR_SHARE = 0.9;
/** Pedidos em menos minutos que isto são poucos para dizer que o app está lento. */
const MIN_LATENCY_SHARE = 0.5;
const MEGABYTE = 1024 * 1024;

interface Sum {
  total: number;
  count: number;
}

interface Minute {
  at: number;
  cpu: Sum;
  memory: Sum;
  latency: Sum;
  errors: number;
}

interface Watched {
  minutes: Minute[];
  over: Map<LimitMetric, OverLimit>;
}

interface WatchedMachine {
  apps: Map<string, Watched>;
  /** Último minuto já conferido. */
  checked?: number;
}

export interface LimitChanges {
  passed: OverLimit[];
  cleared: OverLimit[];
}

/** Compara o consumo dos apps, na média dos últimos minutos, com os limites que cada pessoa escolheu. */
export class LimitWatcher {
  private readonly db: Database;
  private readonly machines = new Map<string, WatchedMachine>();
  private readonly rules = new Map<string, Promise<LimitRule[]>>();

  constructor(db: Database) {
    this.db = db;
  }

  /** Junta uma leitura ao minuto dela. */
  add(machineId: string, apps: LinkApp[], issues: LinkIssue[], now = Date.now()): void {
    const machine: WatchedMachine = this.machines.get(machineId) ?? { apps: new Map() };
    this.machines.set(machineId, machine);
    const at = startOfMinute(now);
    const keys = new Set(apps.map((app) => app.key));
    for (const key of machine.apps.keys()) if (!keys.has(key)) machine.apps.delete(key);
    for (const app of apps) {
      const watched: Watched = machine.apps.get(app.key) ?? { minutes: [], over: new Map() };
      machine.apps.set(app.key, watched);
      let minute = watched.minutes.at(-1);
      if (minute?.at !== at) {
        minute = { at, cpu: zero(), memory: zero(), latency: zero(), errors: 0 };
        watched.minutes = [...watched.minutes.filter((m) => m.at >= at - MAX_LIMIT_MINUTES * MINUTE_MS), minute];
      }
      if (app.status === "online") {
        include(minute.cpu, app.cpuPercent);
        include(minute.memory, app.memoryBytes / MEGABYTE);
        include(minute.latency, app.inside?.http?.p95Ms);
      }
      for (const issue of issues) if (issue.app === app.key) minute.errors += issue.count;
    }
  }

  /** O que passou do limite, ou voltou ao normal, desde a última conferência. Só olha minutos completos. */
  async check(machineId: string, userId: string, now = Date.now()): Promise<LimitChanges> {
    const changes: LimitChanges = { passed: [], cleared: [] };
    const current = startOfMinute(now);
    if (this.machines.get(machineId)?.checked === current) return changes;
    const rules = await this.rulesOf(userId);
    const machine = this.machines.get(machineId);
    if (!machine) return changes; // Desconectou enquanto o banco respondia.
    machine.checked = current;
    for (const [key, watched] of machine.apps) {
      const own = rulesFor(rules, machineId, key);
      for (const metric of watched.over.keys()) if (!own.has(metric)) watched.over.delete(metric);
      for (const [metric, rule] of own) {
        const value = measure(watched.minutes, rule, current);
        const over = watched.over.get(metric);
        // Sem medição suficiente, como em um app que parou, não dá para dizer que voltou ao normal.
        if (value === undefined) watched.over.delete(metric);
        else if (value > rule.max) {
          const next: OverLimit = { key, metric, value, max: rule.max, minutes: rule.minutes, since: over?.since ?? now };
          watched.over.set(metric, next);
          if (!over) changes.passed.push(next);
        } else if (over && value <= rule.max * CLEAR_SHARE) {
          watched.over.delete(metric);
          changes.cleared.push({ ...over, value, max: rule.max, minutes: rule.minutes });
        } else if (over) watched.over.set(metric, { ...over, value, max: rule.max, minutes: rule.minutes });
      }
    }
    return changes;
  }

  /** O que está acima do limite agora. */
  current(machineId: string): OverLimit[] {
    return [...(this.machines.get(machineId)?.apps.values() ?? [])].flatMap(({ over }) => [...over.values()]);
  }

  /** A máquina se desconectou ou saiu do painel. */
  forget(machineId: string): void {
    this.machines.delete(machineId);
  }

  rulesOf(userId: string): Promise<LimitRule[]> {
    let rules = this.rules.get(userId);
    if (!rules) {
      rules = this.load(userId);
      this.rules.set(userId, rules);
      rules.catch(() => this.rules.delete(userId)); // A próxima vez tenta de novo.
    }
    return rules;
  }

  /** Troca todos os limites da pessoa. Valem na próxima leitura de cada máquina. */
  async save(userId: string, rules: LimitRule[]): Promise<LimitRule[]> {
    await this.db.$transaction([this.db.limitRule.deleteMany({ where: { userId } }), this.db.limitRule.createMany({ data: rules.map((rule) => ({ ...rule, userId })) })]);
    this.rules.delete(userId);
    for (const machine of this.machines.values()) machine.checked = undefined;
    return this.rulesOf(userId);
  }

  /** Uma máquina removida leva os limites dela junto. */
  rulesChanged(userId: string): void {
    this.rules.delete(userId);
  }

  private async load(userId: string): Promise<LimitRule[]> {
    const rows = await this.db.limitRule.findMany({ where: { userId }, orderBy: [{ metric: "asc" }, { key: { sort: "asc", nulls: "first" } }] });
    return rows.map((r) => ({ metric: r.metric as LimitMetric, max: r.max, minutes: r.minutes, machineId: r.machineId ?? undefined, key: r.key ?? undefined }));
  }
}

/** O limite próprio do app vale no lugar do geral. */
function rulesFor(rules: LimitRule[], machineId: string, key: string): Map<LimitMetric, LimitRule> {
  const general = rules.filter((r) => r.key === undefined);
  const own = rules.filter((r) => r.key === key && r.machineId === machineId);
  return new Map([...general, ...own].map((rule) => [rule.metric, rule]));
}

/** O valor no período do limite, ou nada se ainda não há medições que bastem. */
function measure(minutes: Minute[], { metric, minutes: length }: LimitRule, current: number): number | undefined {
  const period = minutes.filter((m) => m.at < current && m.at >= current - length * MINUTE_MS);
  if (metric === "errors") return period.length ? period.reduce((sum, m) => sum + m.errors, 0) : undefined;
  const measured = period.map((m) => m[metric]).filter((sum) => sum.count > 0);
  if (!measured.length || measured.length < (metric === "latency" ? length * MIN_LATENCY_SHARE : length)) return undefined;
  return measured.reduce((sum, { total, count }) => sum + total / count, 0) / measured.length;
}

const startOfMinute = (at: number): number => Math.floor(at / MINUTE_MS) * MINUTE_MS;
const zero = (): Sum => ({ total: 0, count: 0 });

function include(sum: Sum, value: number | undefined): void {
  if (value === undefined) return;
  sum.total += value;
  sum.count++;
}

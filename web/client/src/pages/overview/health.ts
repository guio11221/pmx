import type { AppHours, AppUptime, MachineInfo, UptimeHour } from "@web/api.ts";
import { countErrors, hourLabel, sumHours } from "@/charts/hours.ts";
import { statusOf, type Kind } from "@/lib/appStatus.ts";
import { splitKey } from "@/lib/format.ts";
import { targetId } from "@/lib/target.ts";
import { shareOf } from "@/lib/uptime.ts";

const HOUR_MS = 60 * 60_000;
/** O servidor guarda até 30 dias. */
const KEPT_DAYS = 30;
/** Com menos medições que isto no período anterior, a comparação enganaria. */
const MIN_COVERAGE = 0.5;
const WEEK_BLOCK_HOURS = 6;

export type Period = "day" | "week" | "month";
export const PERIODS: Record<Period, string> = { day: "24 horas", week: "7 dias", month: "30 dias" };
const DAYS: Record<Period, number> = { day: 1, week: 7, month: 30 };
const CELLS: Record<Period, number> = { day: 24, week: 28, month: 30 };

/** Os dias a buscar: o período e, se couber no que é guardado, o anterior a ele. */
export const daysToLoad = (period: Period): number => Math.min(KEPT_DAYS, DAYS[period] * 2);

/** Um pedaço do período: uma hora, seis horas ou um dia. */
export interface Slot {
  at: number;
  until: number;
  label: string;
}

/** Os pedaços até agora, no relógio de quem está olhando. */
export function slotsOf(period: Period, now = new Date()): Slot[] {
  const [year, month, day, hour] = [now.getFullYear(), now.getMonth(), now.getDate(), now.getHours()];
  const startOf = (back: number): number => {
    if (period === "day") return Math.floor(now.getTime() / HOUR_MS) * HOUR_MS - back * HOUR_MS;
    if (period === "month") return new Date(year, month, day - back).getTime();
    return new Date(year, month, day, (Math.floor(hour / WEEK_BLOCK_HOURS) - back) * WEEK_BLOCK_HOURS).getTime();
  };
  return Array.from({ length: CELLS[period] }, (_, i) => {
    const back = CELLS[period] - 1 - i;
    const at = startOf(back);
    return { at, until: startOf(back - 1), label: labelOf(period, at) };
  });
}

function labelOf(period: Period, at: number): string {
  if (period === "day") return hourLabel(at);
  const date = new Date(at);
  const day = date.toLocaleDateString("pt-BR", { weekday: "short", day: "2-digit", month: "2-digit" });
  return period === "month" ? day : `${day}, ${date.getHours()}h às ${date.getHours() + WEEK_BLOCK_HOURS}h`;
}

const within = <T extends { at: number }>(points: T[], from: number, until = Infinity): T[] => points.filter((p) => p.at >= from && p.at < until);

export interface HealthCell extends Slot {
  up: number;
  down: number;
  errors: number;
}

/** O tempo no ar e os erros de cada pedaço, somando os apps. */
export function cellsOf(slots: Slot[], uptime: AppUptime[], hours: AppHours[]): HealthCell[] {
  const measured = uptime.flatMap((a) => a.hours);
  const points = hours.flatMap((a) => a.hours);
  return slots.map((slot) => ({ ...slot, ...totalTime(within(measured, slot.at, slot.until)), errors: countErrors(within(points, slot.at, slot.until)) }));
}

export function totalTime(hours: Array<Pick<UptimeHour, "up" | "down">>): { up: number; down: number } {
  return { up: hours.reduce((sum, h) => sum + h.up, 0), down: hours.reduce((sum, h) => sum + h.down, 0) };
}

export interface Totals {
  share?: number;
  down: number;
  errors: number;
}

/** O período anterior, do mesmo tamanho. Nada se ele não foi medido o bastante para comparar. */
export function previousTotals(slots: Slot[], uptime: AppUptime[], hours: AppHours[], now = Date.now()): Totals | undefined {
  const from = slots[0]!.at;
  const before = from - (now - from);
  const measured = uptime.flatMap((a) => a.hours);
  const current = totalTime(within(measured, from));
  const old = totalTime(within(measured, before, from));
  if (old.up + old.down === 0 || old.up + old.down < (current.up + current.down) * MIN_COVERAGE) return undefined;
  return { share: shareOf([old]), down: old.down, errors: countErrors(within(hours.flatMap((a) => a.hours), before, from)) };
}

export interface AppHealth {
  machineId: string;
  key: string;
  kind: Kind;
  label: string;
  /** Segundos fora do ar. */
  down: number;
  errors: number;
  /** Ausentes se o app não rodou no período. */
  cpu?: number;
  memory?: number;
}

/** Os apps de agora. Os de um servidor desconectado não chegam ao vivo, então vêm do histórico. */
export function appsHealth(machines: MachineInfo[], from: number, uptime: AppUptime[], hours: AppHours[]): AppHealth[] {
  const uptimeById = new Map(uptime.map((a) => [targetId(a), a.hours]));
  const hoursById = new Map(hours.map((a) => [targetId(a), a.hours]));
  return machines.flatMap((machine) => {
    const now = machine.apps.map((app) => ({ key: app.key, ...statusOf(app) }));
    const past = machine.online ? [] : [...uptime, ...hours].filter((a) => a.machineId === machine.id).map((a) => a.key);
    const missing = [...new Set(past)].filter((key) => !now.some((a) => a.key === key)).map((key) => ({ key, kind: "off" as const, label: "servidor desconectado" }));
    return [...now, ...missing].map((app) => {
      const id = targetId({ machineId: machine.id, key: app.key });
      const points = within(hoursById.get(id) ?? [], from);
      const cpu = points.flatMap((p) => p.cpu ?? []);
      const memory = points.flatMap((p) => p.memory ?? []);
      return {
        ...app, machineId: machine.id, errors: countErrors(points), down: totalTime(within(uptimeById.get(id) ?? [], from)).down,
        ...(cpu.length && { cpu: cpu.reduce((sum, value) => sum + value, 0) / cpu.length }),
        ...(memory.length && { memory: Math.max(...memory) }),
      };
    });
  });
}

export interface ProjectHealth extends Totals {
  machineId: string;
  project: string;
  apps: AppHealth[];
  cells: HealthCell[];
  cpu?: number;
  memory?: number;
}

/** Um projeto por servidor, mesmo com nomes iguais. Primeiro os que estão com problema agora, depois os que ficaram mais tempo fora e os que mais erraram. */
export function projectsHealth(apps: AppHealth[], slots: Slot[], uptime: AppUptime[], hours: AppHours[]): ProjectHealth[] {
  return [...Map.groupBy(apps, (a) => `${a.machineId} ${splitKey(a.key).project}`).values()].map((own) => {
    const { machineId, key } = own[0]!;
    const { project } = splitKey(key);
    const ids = new Set(own.map(targetId));
    const ownHours = hours.filter((a) => ids.has(targetId(a)));
    const cells = cellsOf(slots, uptime.filter((a) => ids.has(targetId(a))), ownHours);
    const memory = sumHours(ownHours.map((a) => within(a.hours, slots[0]!.at)), (h) => h.memory).map((p) => p.value);
    const cpu = own.flatMap((a) => a.cpu ?? []);
    return {
      machineId, project, apps: own, cells, share: shareOf(cells), down: totalTime(cells).down, errors: cells.reduce((sum, c) => sum + c.errors, 0),
      ...(cpu.length && { cpu: cpu.reduce((sum, value) => sum + value, 0) }),
      ...(memory.length && { memory: Math.max(...memory) }),
    };
  }).sort((a, b) => Number(isBad(b)) - Number(isBad(a)) || b.down - a.down || b.errors - a.errors || a.project.localeCompare(b.project));
}

export const isBad = ({ apps }: Pick<ProjectHealth, "apps">): boolean => apps.some((a) => a.kind === "bad");

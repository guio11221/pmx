import type { HourPoint } from "@web/api.ts";
import { megabytes, percent, plural } from "@/lib/format.ts";

export const HOUR_MS = 60 * 60_000;
export const HIGH_CPU = 80;
export const MEDIUM_CPU = 40;
const DAY_HOURS = 24;

const startOfHour = (at: number) => Math.floor(at / HOUR_MS) * HOUR_MS;

/** Todas as horas do período, até a atual, inclusive as que não têm dados. */
export function lastHours(points: HourPoint[], hours = DAY_HOURS): HourPoint[] {
  const byHour = new Map(points.map((p) => [p.at, p]));
  const last = startOfHour(Date.now());
  return Array.from({ length: hours }, (_, i) => {
    const at = last - (hours - 1 - i) * HOUR_MS;
    return byHour.get(at) ?? { at, errors: 0 };
  });
}

export interface Day {
  at: number;
  /** Da meia-noite às 23h. As que ainda não chegaram ficam vazias. */
  hours: Array<HourPoint | undefined>;
}

/** Os últimos dias do calendário, com as horas no relógio de quem está olhando. */
export function lastDays(points: HourPoint[], days: number): Day[] {
  const byHour = new Map(points.map((p) => [p.at, p]));
  const now = new Date();
  return Array.from({ length: days }, (_, i) => {
    const date = now.getDate() - (days - 1 - i);
    const hours = Array.from({ length: DAY_HOURS }, (_, hour) => {
      const at = startOfHour(new Date(now.getFullYear(), now.getMonth(), date, hour).getTime());
      return at > now.getTime() ? undefined : (byHour.get(at) ?? { at, errors: 0 });
    });
    return { at: new Date(now.getFullYear(), now.getMonth(), date).getTime(), hours };
  });
}

/** Os erros de cada hora, somados entre várias listas. */
export function sumErrors(lists: HourPoint[][]): HourPoint[] {
  const hours = new Map<number, number>();
  for (const { at, errors } of lists.flat()) hours.set(at, (hours.get(at) ?? 0) + errors);
  return [...hours].map(([at, errors]) => ({ at, errors }));
}

export const countErrors = (points: HourPoint[]): number => points.reduce((sum, p) => sum + p.errors, 0);

export const hourLabel = (at: number): string => new Date(at).toLocaleString("pt-BR", { weekday: "short", hour: "2-digit", minute: "2-digit" });

export function describe({ at, cpu, memory, errors }: HourPoint): string {
  const usage = cpu === undefined ? "não rodou" : `CPU ${percent(cpu)}, RAM ${megabytes(memory ?? 0)}`;
  return `${hourLabel(at)}: ${usage}${errors ? `, ${plural(errors, "erro", "erros")}` : ""}`;
}

export function level({ cpu, errors }: HourPoint): string {
  if (errors) return "error";
  if (cpu === undefined) return "none";
  return cpu >= HIGH_CPU ? "high" : cpu >= MEDIUM_CPU ? "medium" : "low";
}

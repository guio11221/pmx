import type { UptimeHour } from "@web/api.ts";

const HOUR_MS = 60 * 60_000;

export interface UptimeDay {
  at: number;
  up: number;
  down: number;
}

/** De 0 a 100, ou nada se não houve medição. */
export function shareOf(hours: Array<Pick<UptimeHour, "up" | "down">>): number | undefined {
  const up = hours.reduce((sum, h) => sum + h.up, 0);
  const down = hours.reduce((sum, h) => sum + h.down, 0);
  return up + down > 0 ? (up / (up + down)) * 100 : undefined;
}

/** As últimas horas, contando a atual. */
export const recentHours = (hours: UptimeHour[], amount: number, now = Date.now()): UptimeHour[] => hours.filter((h) => h.at > now - amount * HOUR_MS);

/** Arredonda para baixo: 99,996% não pode virar 100% se houve uma queda. */
export function uptimeText(share: number | undefined): string {
  if (share === undefined) return "–";
  return `${(Math.floor(share * 100) / 100).toLocaleString("pt-BR", { maximumFractionDigits: 2 })}%`;
}

/** Um item por dia do calendário de quem está olhando, inclusive os sem medição. */
export function uptimeDays(hours: UptimeHour[], days: number, now = new Date()): UptimeDay[] {
  const startOfDay = (offset: number) => new Date(now.getFullYear(), now.getMonth(), now.getDate() - offset).getTime();
  return Array.from({ length: days }, (_, i) => {
    const at = startOfDay(days - 1 - i);
    const next = startOfDay(days - 2 - i);
    const own = hours.filter((h) => h.at >= at && h.at < next);
    return { at, up: own.reduce((sum, h) => sum + h.up, 0), down: own.reduce((sum, h) => sum + h.down, 0) };
  });
}

import type { ReactNode } from "react";
import type { UptimeHour } from "@web/api.ts";
import { duration } from "@/lib/format.ts";
import { shareOf, uptimeDays, uptimeText, type UptimeDay } from "@/lib/uptime.ts";

/** Abaixo disso, o dia teve uma queda que alguém deve ter notado. */
const GOOD_SHARE = 99;

/** Uma barra por dia, com a cor de quanto o app ficou no ar. */
export function UptimeBars({ hours, days }: { hours: UptimeHour[]; days: number }): ReactNode {
  const cells = uptimeDays(hours, days);
  return (
    <div className="uptime-chart">
      <div className="uptime-bars" role="img" aria-label={`Últimos ${days} dias: ${uptimeText(shareOf(cells))} do tempo no ar`}>
        {cells.map((day) => <span key={day.at} data-level={levelOf(day)} data-tip={describe(day)} />)}
      </div>
      <p className="chart-axis" aria-hidden="true"><span>{days} dias atrás</span><span>hoje</span></p>
    </div>
  );
}

function levelOf(day: UptimeDay): string {
  const share = shareOf([day]);
  if (share === undefined) return "none";
  return share === 100 ? "up" : share >= GOOD_SHARE ? "shaky" : "error";
}

function describe(day: UptimeDay): string {
  const date = new Date(day.at).toLocaleDateString("pt-BR", { weekday: "short", day: "2-digit", month: "2-digit" });
  const share = shareOf([day]);
  if (share === undefined) return `${date}: sem medição`;
  return `${date}: ${uptimeText(share)} no ar${day.down ? `, ${duration(day.down * 1000)} fora` : ""}`;
}

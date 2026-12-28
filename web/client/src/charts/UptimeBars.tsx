import type { ReactNode } from "react";
import type { UptimeHour } from "@web/api.ts";
import { duration, plural } from "@/lib/format.ts";
import { shareOf, uptimeDays, uptimeText } from "@/lib/uptime.ts";

/** Abaixo disso, houve uma queda que alguém deve ter notado. */
const GOOD_SHARE = 99;

interface TrackCell {
  at: number;
  label: string;
  up: number;
  down: number;
  errors?: number;
}

/** Uma barra por dia, com a cor de quanto o app ficou no ar. */
export function UptimeBars({ hours, days }: { hours: UptimeHour[]; days: number }): ReactNode {
  const cells = uptimeDays(hours, days).map((day) => ({ ...day, label: new Date(day.at).toLocaleDateString("pt-BR", { weekday: "short", day: "2-digit", month: "2-digit" }) }));
  return (
    <div className="uptime-chart">
      <UptimeTrack cells={cells} label={`Últimos ${days} dias: ${uptimeText(shareOf(cells))} do tempo no ar`} />
      <p className="chart-axis" aria-hidden="true"><span>{days} dias atrás</span><span>hoje</span></p>
    </div>
  );
}

/** O mesmo, para pedaços de qualquer tamanho. */
export function UptimeTrack({ cells, label }: { cells: TrackCell[]; label: string }): ReactNode {
  return (
    <div className="uptime-bars" role="img" aria-label={label}>
      {cells.map((cell) => <span key={cell.at} data-level={levelOf(cell)} data-tip={describe(cell)} />)}
    </div>
  );
}

function levelOf(cell: TrackCell): string {
  const share = shareOf([cell]);
  if (share === undefined) return "none";
  return share === 100 ? "up" : share >= GOOD_SHARE ? "shaky" : "error";
}

function describe(cell: TrackCell): string {
  const share = shareOf([cell]);
  const errors = cell.errors ? `, ${plural(cell.errors, "erro", "erros")}` : "";
  if (share === undefined) return `${cell.label}: sem medição${errors}`;
  return `${cell.label}: ${uptimeText(share)} no ar${cell.down ? `, ${duration(cell.down * 1000)} fora` : ""}${errors}`;
}

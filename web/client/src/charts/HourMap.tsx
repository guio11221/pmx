import type { ReactNode } from "react";
import type { HourPoint } from "@web/api.ts";
import { plural } from "@/lib/format.ts";
import { describe, HIGH_CPU, lastDays, lastHours, level, MEDIUM_CPU } from "./hours.ts";

const DAYS = 7;
/** Uma marca a cada tantas horas. */
const TICK_HOURS = 6;

const Cell = ({ point }: { point: HourPoint }) => <span data-level={level(point)} data-tip={describe(point)} />;
const summary = (points: HourPoint[]) => `${plural(points.filter((p) => p.errors).length, "hora", "horas")} com erros`;

/** As últimas 24 horas, um quadrado por hora, com a cor do que houve nela. */
export function DayMap({ points }: { points: HourPoint[] }): ReactNode {
  const cells = lastHours(points);
  return <div className="hour-map" role="img" aria-label={`Últimas 24 horas: ${summary(cells)}`}>{cells.map((cell) => <Cell key={cell.at} point={cell} />)}</div>;
}

/** Os últimos 7 dias, um por linha, da meia-noite às 23h. */
export function WeekMap({ points }: { points: HourPoint[] }): ReactNode {
  const days = lastDays(points, DAYS);
  const cells = days.flatMap((d) => d.hours).filter((h) => h !== undefined);
  return (
    <div className="week-map" role="img" aria-label={`Últimos ${DAYS} dias: ${summary(cells)}`}>
      {days.map((day) => (
        <div key={day.at} className="week-day">
          <span className="muted">{new Date(day.at).toLocaleDateString("pt-BR", { weekday: "short", day: "2-digit" })}</span>
          {day.hours.map((hour, i) => (hour ? <Cell key={i} point={hour} /> : <span key={i} />))}
        </div>
      ))}
      <div className="week-day week-axis" aria-hidden="true">
        <span />
        {Array.from({ length: 24 }, (_, i) => <span key={i}>{i % TICK_HOURS ? "" : `${i}h`}</span>)}
      </div>
    </div>
  );
}

export function HourLegend(): ReactNode {
  return (
    <p className="legend">
      <span><i data-level="low" />CPU normal</span>
      <span><i data-level="medium" />acima de {MEDIUM_CPU}%</span>
      <span><i data-level="high" />acima de {HIGH_CPU}%</span>
      <span><i data-level="error" />com erros</span>
      <span><i data-level="none" />não rodou</span>
    </p>
  );
}

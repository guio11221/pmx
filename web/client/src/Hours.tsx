import type { ReactNode } from "react";
import type { HourPoint } from "../../shared/api.ts";
import { megabytes, percent, plural } from "./format.ts";

export const HOUR_MS = 60 * 60_000;
const HIGH_CPU = 80;
const MEDIUM_CPU = 40;

/** Todas as horas do período, até a atual, inclusive as que não têm dados. */
function fill(points: HourPoint[], hours: number): HourPoint[] {
  const byHour = new Map(points.map((p) => [p.at, p]));
  const last = Math.floor(Date.now() / HOUR_MS) * HOUR_MS;
  return Array.from({ length: hours }, (_, i) => {
    const at = last - (hours - 1 - i) * HOUR_MS;
    return byHour.get(at) ?? { at, errors: 0 };
  });
}

const hourLabel = (at: number) => new Date(at).toLocaleString("pt-BR", { weekday: "short", hour: "2-digit", minute: "2-digit" });

function describe({ at, cpu, memory, errors }: HourPoint): string {
  const usage = cpu === undefined ? "não rodou" : `CPU ${percent(cpu)}, RAM ${megabytes(memory ?? 0)}`;
  return `${hourLabel(at)}: ${usage}${errors ? `, ${plural(errors, "erro", "erros")}` : ""}`;
}

function level({ cpu, errors }: HourPoint): string {
  if (errors) return "error";
  if (cpu === undefined) return "none";
  return cpu >= HIGH_CPU ? "high" : cpu >= MEDIUM_CPU ? "medium" : "low";
}

/** Um quadrado por hora, com a cor do que houve nela. */
export function HourMap({ points, hours }: { points: HourPoint[]; hours: number }): ReactNode {
  const cells = fill(points, hours);
  const bad = cells.filter((c) => c.errors).length;
  return (
    <div className="hour-map" role="img" aria-label={`Últimas ${hours} horas: ${plural(bad, "hora", "horas")} com erros`}>
      {cells.map((cell) => <span key={cell.at} data-level={level(cell)} title={describe(cell)} />)}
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

/** Erros por hora nas últimas 24 horas. */
export function ErrorBars({ points, hours = 24 }: { points: HourPoint[]; hours?: number }): ReactNode {
  const cells = fill(points, hours);
  const max = Math.max(1, ...cells.map((c) => c.errors));
  const total = cells.reduce((sum, c) => sum + c.errors, 0);
  return (
    <div className="bars" role="img" aria-label={`${plural(total, "erro", "erros")} nas últimas ${hours} horas`}>
      <span className="bars-max">{total ? max : ""}</span>
      {cells.map((c) => <i key={c.at} title={`${hourLabel(c.at)}: ${plural(c.errors, "erro", "erros")}`} style={{ height: c.errors ? `${Math.max(8, (c.errors / max) * 100)}%` : "2px" }} />)}
    </div>
  );
}

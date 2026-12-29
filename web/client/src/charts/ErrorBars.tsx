import type { ReactNode } from "react";
import type { HourPoint } from "@web/api.ts";
import { count, plural } from "@/lib/format.ts";
import { countErrors, hourLabel, lastHours } from "./hours.ts";

/** Abaixo disso, a barra de uma hora com poucos erros sumiria. */
const MIN_HEIGHT = 8;
/** Uma barra por hora não caberia em vários dias. */
const GROUP_HOURS = 6;

interface ErrorCell {
  at: number;
  label: string;
  errors: number;
}

const maxOf = (cells: ErrorCell[]): number => Math.max(1, ...cells.map((c) => c.errors));
const totalOf = (cells: ErrorCell[]): number => cells.reduce((sum, c) => sum + c.errors, 0);

/** Erros por hora nas últimas 24 horas ou, em vários dias, a cada 6 horas. `axis` mostra a escala e o período. */
export function ErrorBars({ points, axis, days = 1 }: { points: HourPoint[]; axis?: boolean; days?: number }): ReactNode {
  if (days > 1) {
    const hours = lastHours(points, days * 24);
    const cells = Array.from({ length: hours.length / GROUP_HOURS }, (_, i) => {
      const group = hours.slice(i * GROUP_HOURS, (i + 1) * GROUP_HOURS);
      return { at: group[0]!.at, errors: countErrors(group), label: `${hourLabel(group[0]!.at)}, ${GROUP_HOURS} horas` };
    });
    return <ErrorColumns cells={cells} startLabel={`${days} dias atrás`} unit={`a cada ${GROUP_HOURS} horas`} />;
  }
  const cells = lastHours(points).map(({ at, errors }) => ({ at, errors, label: hourLabel(at) }));
  if (axis) return <ErrorColumns cells={cells} startLabel="24 horas atrás" unit="por hora" />;
  return <Bars cells={cells} label={`${plural(totalOf(cells), "erro", "erros")} nas últimas 24 horas`} />;
}

/** O gráfico com a escala e o período, para pedaços de qualquer tamanho. */
export function ErrorColumns({ cells, startLabel, unit = "por barra" }: { cells: ErrorCell[]; startLabel: string; unit?: string }): ReactNode {
  const total = totalOf(cells);
  return (
    <div className="bars-chart">
      <p className="chart-axis"><span>{total ? `máx. ${count(maxOf(cells))} ${unit}` : "Nenhum erro no período"}</span></p>
      <Bars cells={cells} label={`${plural(total, "erro", "erros")} desde ${startLabel}`} />
      <p className="chart-axis" aria-hidden="true"><span>{startLabel}</span><span>agora</span></p>
    </div>
  );
}

function Bars({ cells, label }: { cells: ErrorCell[]; label: string }): ReactNode {
  const max = maxOf(cells);
  return (
    <div className="bars" role="img" aria-label={label}>
      {cells.map((c) => (
        <span key={c.at} data-tip={`${c.label}: ${plural(c.errors, "erro", "erros")}`}>
          <i data-empty={!c.errors || undefined} style={{ height: c.errors ? `${Math.max(MIN_HEIGHT, (c.errors / max) * 100)}%` : "2px" }} />
        </span>
      ))}
    </div>
  );
}

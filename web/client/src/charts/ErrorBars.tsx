import type { ReactNode } from "react";
import type { HourPoint } from "@web/api.ts";
import { count, plural } from "@/lib/format.ts";
import { countErrors, hourLabel, lastHours } from "./hours.ts";

/** Abaixo disso, a barra de uma hora com poucos erros sumiria. */
const MIN_HEIGHT = 8;

/** Erros por hora nas últimas 24 horas. `axis` mostra a escala e o período. */
export function ErrorBars({ points, axis }: { points: HourPoint[]; axis?: boolean }): ReactNode {
  const cells = lastHours(points);
  const max = Math.max(1, ...cells.map((c) => c.errors));
  const total = countErrors(cells);
  return (
    <div className={axis ? "bars-chart" : undefined}>
      {axis && <p className="chart-axis"><span>{total ? `máx. ${count(max)} por hora` : "Nenhum erro no período"}</span></p>}
      <div className="bars" role="img" aria-label={`${plural(total, "erro", "erros")} nas últimas 24 horas`}>
        {cells.map((c) => (
          <span key={c.at} data-tip={`${hourLabel(c.at)}: ${plural(c.errors, "erro", "erros")}`}>
            <i data-empty={!c.errors || undefined} style={{ height: c.errors ? `${Math.max(MIN_HEIGHT, (c.errors / max) * 100)}%` : "2px" }} />
          </span>
        ))}
      </div>
      {axis && <p className="chart-axis" aria-hidden="true"><span>24 horas atrás</span><span>agora</span></p>}
    </div>
  );
}

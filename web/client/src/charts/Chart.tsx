import { useState, type PointerEvent, type ReactNode } from "react";
import type { AppEvent } from "@pmx/protocol.ts";
import { Plot, WIDTH, xOf, yOf, type Point, type Span } from "./Plot.tsx";

interface ChartProps {
  title: string;
  current: string;
  note: string;
  points: Point[];
  span: Span;
  max: number;
  limit?: number;
  events: AppEvent[];
  format: (value: number) => string;
  formatTime: (at: number) => string;
  startLabel: string;
}

/** Gráfico do app escolhido, com o valor de cada momento ao passar o mouse. */
export function Chart({ title, current, note, points, span, max, limit, events, format, formatTime, startLabel }: ChartProps): ReactNode {
  const [pointer, setPointer] = useState<number>();
  const move = (event: PointerEvent<HTMLDivElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    setPointer((event.clientX - box.left) / box.width);
  };
  const at = pointer === undefined ? undefined : span.from + pointer * (span.to - span.from);
  const near = at === undefined ? undefined : points.reduce<Point | undefined>((best, p) => (!best || Math.abs(p.at - at) < Math.abs(best.at - at) ? p : best), undefined);
  const x = near ? Math.min(1, Math.max(0, xOf(near.at, span) / WIDTH)) : 0;
  return (
    <figure>
      <figcaption>
        <span className="muted">{title}</span>
        <strong>{current}</strong>
        <span className="muted">{note}</span>
      </figcaption>
      <div className="plot" onPointerMove={move} onPointerLeave={() => setPointer(undefined)}>
        <Plot points={points} span={span} max={max} events={events} />
        {/* O limite já diz a escala, e os dois rótulos ficariam um sobre o outro. */}
        {limit ? <span className="limit" style={{ top: `${yOf(limit, max)}%` }} /> : <span className="chart-top">{format(max)}</span>}
        {near && (
          <>
            <span className="cross" style={{ left: `${x * 100}%` }} />
            {/* O balão fica do lado que tem espaço. */}
            <span className="tip" style={x < 0.5 ? { left: `${x * 100}%` } : { right: `${(1 - x) * 100}%` }}>
              <strong>{format(near.value)}</strong> {formatTime(near.at)}
            </span>
          </>
        )}
      </div>
      <div className="chart-axis" aria-hidden="true">
        <span>{startLabel}</span>
        <span>agora</span>
      </div>
    </figure>
  );
}

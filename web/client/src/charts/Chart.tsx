import { useState, type PointerEvent, type ReactNode } from "react";
import type { AppEvent } from "@pmx/protocol.ts";
import type { ReleaseInfo } from "@web/api.ts";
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
  /** As atualizações do período, para ver o que mudou depois de cada uma. */
  releases?: ReleaseInfo[];
  format: (value: number) => string;
  formatTime: (at: number) => string;
  startLabel: string;
}

/** Gráfico do app escolhido, com o valor de cada momento ao passar o mouse. */
export function Chart({ title, current, note, points, span, max, limit, events, releases = [], format, formatTime, startLabel }: ChartProps): ReactNode {
  const [pointer, setPointer] = useState<number>();
  const move = (event: PointerEvent<HTMLDivElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    setPointer((event.clientX - box.left) / box.width);
  };
  const at = pointer === undefined ? undefined : span.from + pointer * (span.to - span.from);
  const near = at === undefined ? undefined : points.reduce<Point | undefined>((best, p) => (!best || Math.abs(p.at - at) < Math.abs(best.at - at) ? p : best), undefined);
  const place = (time: number) => Math.min(1, Math.max(0, xOf(time, span) / WIDTH));
  const marks = releases.flatMap(({ at, undoneAt, from, to }) => [
    { at, text: `atualizado para ${to.id}` }, ...(undoneAt ? [{ at: undoneAt, text: `voltou para ${from.id}` }] : []),
  ]).filter((mark) => mark.at >= span.from && mark.at <= span.to);
  const x = near ? place(near.at) : 0;
  const mark = pointer === undefined ? undefined : marks.find((m) => Math.abs(place(m.at) - pointer) < 0.02);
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
        {marks.map((m) => <span key={m.at} className="release-mark" style={{ left: `${place(m.at) * 100}%` }} title={m.text} />)}
        {near && (
          <>
            <span className="cross" style={{ left: `${x * 100}%` }} />
            {/* O balão fica do lado que tem espaço. */}
            <span className="tip" style={x < 0.5 ? { left: `${x * 100}%` } : { right: `${(1 - x) * 100}%` }}>
              <strong>{format(near.value)}</strong> {formatTime(near.at)}{mark && `, ${mark.text}`}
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

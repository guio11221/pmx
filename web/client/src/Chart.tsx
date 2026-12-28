import { useState, type PointerEvent, type ReactNode } from "react";
import type { AppEvent } from "../../../src/shared/protocol.ts";
import { EVENTS } from "./format.ts";

const WIDTH = 1000;
const HEIGHT = 100;

export interface Point {
  at: number;
  value: number;
}

export interface Span {
  from: number;
  to: number;
  /** Um intervalo maior que este é falta de medição, e a linha é interrompida. */
  gapMs: number;
}

const xOf = (at: number, { from, to }: Span) => ((at - from) / (to - from)) * WIDTH;
const yOf = (value: number, max: number) => HEIGHT - (max ? Math.min(1, value / max) : 0) * (HEIGHT - 4) - 2;

/** Linha e área das medições, mais um traço para cada evento. */
export function Plot({ points, span, max, events }: { points: Point[]; span: Span; max: number; events: AppEvent[] }): ReactNode {
  let line = "";
  let area = "";
  let start = 0;
  const visible = points.filter((p) => p.at >= span.from - span.gapMs);
  visible.forEach(({ at, value }, i) => {
    const x = xOf(at, span).toFixed(1);
    const y = yOf(value, max).toFixed(1);
    const previous = visible[i - 1];
    const next = visible[i + 1];
    if (!previous || at - previous.at > span.gapMs) {
      start = Number(x);
      line += `M${x} ${y}`;
      area += `M${x} ${HEIGHT}L${x} ${y}`;
    } else {
      line += `L${x} ${y}`;
      area += `L${x} ${y}`;
    }
    if (!next || next.at - at > span.gapMs) {
      if (start === Number(x)) line += "h1"; // Uma medição sozinha ainda precisa aparecer.
      area += `L${x} ${HEIGHT}Z`;
    }
  });
  return (
    <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} preserveAspectRatio="none" aria-hidden="true">
      <path d={area} className="area" />
      <path d={line} className="line" />
      {events
        .filter((e) => e.at > span.from && e.type !== "healthy")
        .map((e) => {
          const x = xOf(e.at, span);
          return <line key={`${e.at} ${e.type}`} x1={x} x2={x} y1={0} y2={HEIGHT} className={EVENTS[e.type]?.bad ? "mark mark-bad" : "mark"} />;
        })}
    </svg>
  );
}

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
        <span>{title}</span>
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

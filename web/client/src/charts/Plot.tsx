import type { ReactNode } from "react";
import type { AppEvent } from "@pmx/protocol.ts";
import { EVENTS } from "@/lib/appStatus.ts";

export const WIDTH = 1000;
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

export const xOf = (at: number, { from, to }: Span) => ((at - from) / (to - from)) * WIDTH;
export const yOf = (value: number, max: number) => HEIGHT - (max ? Math.min(1, value / max) : 0) * (HEIGHT - 4) - 2;

/** Linha e área das medições, mais um traço para cada evento. */
export function Plot({ points, span, max, events = [] }: { points: Point[]; span: Span; max: number; events?: AppEvent[] }): ReactNode {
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
    <svg className="plot-lines" viewBox={`0 0 ${WIDTH} ${HEIGHT}`} preserveAspectRatio="none" aria-hidden="true">
      <path d={area} className="area" />
      <path d={line} className="line" />
      {events
        .filter((e) => e.at > span.from && e.type !== "healthy")
        .map((e) => {
          const x = xOf(e.at, span);
          return <line key={`${e.at} ${e.type}`} x1={x} x2={x} y1={0} y2={HEIGHT} className={EVENTS[e.type]?.kind === "bad" ? "mark mark-bad" : "mark"} />;
        })}
    </svg>
  );
}

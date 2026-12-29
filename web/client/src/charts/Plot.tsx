import { useId, type ReactNode } from "react";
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

/** Uma curva que passa por todas as medições sem inventar picos entre elas. */
function curve(points: Array<[x: number, y: number]>): string {
  const slopes = points.slice(1).map(([x, y], i) => (y - points[i]![1]) / (x - points[i]![0] || 1));
  const tangent = (i: number) => {
    const [a, b] = [slopes[i - 1], slopes[i]];
    if (a === undefined || b === undefined) return a ?? b ?? 0;
    return a * b <= 0 ? 0 : (2 * a * b) / (a + b);
  };
  const text = (n: number) => n.toFixed(1);
  return points.slice(1).map(([x, y], i) => {
    const [x0, y0] = points[i]!;
    const third = (x - x0) / 3;
    return `C${text(x0 + third)} ${text(y0 + tangent(i) * third)} ${text(x - third)} ${text(y - tangent(i + 1) * third)} ${text(x)} ${text(y)}`;
  }).join("");
}

/** Linha e área das medições, mais um traço para cada evento. */
export function Plot({ points, span, max, events = [] }: { points: Point[]; span: Span; max: number; events?: AppEvent[] }): ReactNode {
  const fade = useId();
  const pieces: Array<Array<[number, number]>> = [];
  let last = -Infinity;
  for (const { at, value } of points) {
    if (at < span.from - span.gapMs) continue;
    if (at - last > span.gapMs) pieces.push([]);
    pieces.at(-1)!.push([xOf(at, span), yOf(value, max)]);
    last = at;
  }
  let line = "";
  let area = "";
  for (const piece of pieces) {
    const [x, y] = piece[0]!;
    const path = `${x.toFixed(1)} ${y.toFixed(1)}${piece.length > 1 ? curve(piece) : "h1"}`; // Uma medição sozinha ainda precisa aparecer.
    line += `M${path}`;
    area += `M${x.toFixed(1)} ${HEIGHT}L${path}V${HEIGHT}Z`;
  }
  return (
    <svg className="plot-lines" viewBox={`0 0 ${WIDTH} ${HEIGHT}`} preserveAspectRatio="none" aria-hidden="true">
      <linearGradient id={fade} x1="0" x2="0" y1="0" y2="1"><stop offset="0" /><stop offset="1" /></linearGradient>
      <path d={area} className="area" fill={`url(#${fade})`} />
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

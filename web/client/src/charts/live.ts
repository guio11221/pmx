import type { AppInside, InsideSample, MetricSample } from "@pmx/protocol.ts";
import type { MachineInfo } from "@web/api.ts";
import type { PlacedApp } from "@/lib/target.ts";
import type { Point, Span } from "./Plot.tsx";

const LIVE_MS = 5 * 60_000;
const LIVE_GAP_MS = 15_000;
/** Sem um mínimo, um app parado em 0,1% pareceria ocupado. */
export const MIN_CPU_SCALE = 5;

/** Os últimos cinco minutos, no relógio da máquina. */
export const liveSpan = ({ now }: MachineInfo): Span => ({ from: now - LIVE_MS, to: now, gapMs: LIVE_GAP_MS });

/** As medições recentes de um app, prontas para desenhar, com a escala de cada uma. */
export function liveUsage({ app }: PlacedApp): { cpu: Point[]; cpuMax: number; memory: Point[]; memoryMax: number } {
  const read = (value: (s: MetricSample) => number): Point[] => app.samples.map((s) => ({ at: s.at, value: value(s) }));
  const cpu = read((s) => s.cpuPercent);
  return {
    cpu,
    cpuMax: Math.max(MIN_CPU_SCALE, app.cpuPercent, ...cpu.map((p) => p.value)),
    memory: read((s) => s.memoryBytes),
    memoryMax: Math.max(app.maxMemoryBytes ?? 0, app.peakMemoryBytes) * 1.1,
  };
}

const TOTALS_STEP_MS = 5000;
/** O tempo dos totais é relativo a agora, porque o relógio de cada máquina pode ser diferente. */
export const TOTALS_SPAN: Span = { from: -LIVE_MS, to: 0, gapMs: LIVE_GAP_MS };

/** CPU, na média das máquinas, e memória de todos os apps juntos nos últimos cinco minutos. */
export function liveTotals(machines: MachineInfo[]): { cpu: Point[]; memory: Point[] } {
  const cpu: Point[] = [];
  const memory: Point[] = [];
  for (let at = -LIVE_MS; at <= 0; at += TOTALS_STEP_MS) {
    // Cada app é medido em um instante: vale a última medição dele até este ponto.
    const samples = machines.flatMap(({ now, apps }) => apps.flatMap((app) => app.samples.findLast((s) => s.at - now <= at && s.at - now > at - LIVE_GAP_MS) ?? []));
    if (!samples.length) continue;
    cpu.push({ at, value: samples.reduce((sum, s) => sum + s.cpuPercent, 0) / machines.length });
    memory.push({ at, value: samples.reduce((sum, s) => sum + s.memoryBytes, 0) });
  }
  return { cpu, memory };
}

/** Sem um mínimo, um atraso irrisório pareceria grave. */
const MIN_LOOP_SCALE = 50;
const MIN_TIME_SCALE = 100;

/** O mesmo, do que o módulo mede dentro do app. */
export function insideUsage({ samples }: AppInside): Record<"heap" | "loop" | "requests" | "p95", Point[]> & Record<"heapMax" | "loopMax" | "requestsMax" | "p95Max", number> {
  const read = (value: (s: InsideSample) => number | undefined): Point[] => samples.flatMap((s) => { const v = value(s); return v === undefined ? [] : [{ at: s.at, value: v }]; });
  const top = (points: Point[], min: number) => Math.max(min, ...points.map((p) => p.value)) * 1.1;
  const heap = read((s) => s.heapUsedBytes);
  const loop = read((s) => s.loopDelayMs);
  const requests = read((s) => s.perMinute);
  const p95 = read((s) => s.p95Ms);
  return { heap, heapMax: top(heap, 0), loop, loopMax: top(loop, MIN_LOOP_SCALE), requests, requestsMax: top(requests, 10), p95, p95Max: top(p95, MIN_TIME_SCALE) };
}

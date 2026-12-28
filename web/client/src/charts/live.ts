import type { MetricSample } from "@pmx/protocol.ts";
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

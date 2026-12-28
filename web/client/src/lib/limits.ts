import type { LimitMetric, OverLimit } from "@web/api.ts";
import { count, milliseconds, percent } from "./format.ts";

export const LIMITS: Record<LimitMetric, { label: string; unit: string; highest: number; format: (value: number) => string }> = {
  cpu: { label: "CPU", unit: "%", highest: 100, format: percent },
  memory: { label: "Memória", unit: "MB", highest: 1024 * 1024, format: (value) => `${count(Math.round(value))} MB` },
  latency: { label: "Tempo de resposta p95", unit: "ms", highest: 600_000, format: milliseconds },
  errors: { label: "Erros", unit: "erros", highest: 1_000_000, format: (value) => count(value) },
};

export function describeLimit({ metric, value, max, minutes }: OverLimit): string {
  const { label, format } = LIMITS[metric];
  return `${label}: ${format(value)} em ${minutes} min, limite ${format(max)}`;
}

import type { ReactNode } from "react";
import type { MetricItem } from "@/lib/metrics.ts";

/** Muitos números pequenos, lado a lado. */
export function MetricGrid({ items }: { items: MetricItem[] }): ReactNode {
  return <dl className="metric-grid">{items.map(({ name, value, title }) => <div key={name} title={title}><dt>{name}</dt><dd>{value}</dd></div>)}</dl>;
}

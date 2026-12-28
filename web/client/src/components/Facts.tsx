import type { ReactNode } from "react";

/** Pares de nome e valor. Os que não têm valor não aparecem. */
export function Facts({ items }: { items: Array<[string, ReactNode]> }): ReactNode {
  return (
    <dl className="facts">
      {items.map(([term, value]) => value !== undefined && value !== false && value !== "" && <div key={term}><dt>{term}</dt><dd>{value}</dd></div>)}
    </dl>
  );
}

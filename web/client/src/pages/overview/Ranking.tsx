import type { ReactNode } from "react";
import { appPath } from "@/lib/route.ts";
import { shortKey } from "@/lib/format.ts";
import { targetId } from "@/lib/target.ts";
import { usePanel } from "@/live/PanelContext.ts";
import type { AppHealth } from "./health.ts";

const MAX_ROWS = 5;

/** Os apps com os maiores valores, com uma barra em proporção ao primeiro. */
export function Ranking({ apps, read, format, bad }: { apps: AppHealth[]; read: (app: AppHealth) => number | undefined; format: (value: number) => string; bad?: boolean }): ReactNode {
  const { machines } = usePanel();
  const rows = apps.map((app) => ({ app, value: read(app) ?? 0 })).filter(({ value }) => value > 0).sort((a, b) => b.value - a.value).slice(0, MAX_ROWS);
  return (
    <ol className="ranking" data-bad={bad || undefined}>
      {rows.map(({ app, value }) => (
        <li key={targetId(app)}>
          <a href={appPath(app.machineId, app.key)}>{shortKey(app.key)}{machines.length > 1 && <small> {machines.find((m) => m.id === app.machineId)?.name}</small>}</a>
          <strong>{format(value)}</strong>
          <span className="ranking-track" aria-hidden="true"><i style={{ width: `${(value / rows[0]!.value) * 100}%` }} /></span>
        </li>
      ))}
    </ol>
  );
}

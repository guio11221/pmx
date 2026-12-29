import type { ReactNode } from "react";
import { count, plural } from "@/lib/format.ts";
import { targetId } from "@/lib/target.ts";
import type { AppLabel } from "./appLabels.ts";
import type { LogRecord } from "./records.ts";

interface Props {
  labels: ReadonlyMap<string, AppLabel>;
  /** Os escolhidos. Vazio é todos. */
  picked: string[];
  records: LogRecord[];
  onPick: (picked: string[]) => void;
}

/** Os apps do log, com quanto cada um escreveu. Dá para ver um, alguns ou todos. */
export function AppChips({ labels, picked, records, onPick }: Props): ReactNode {
  const totals = new Map<string, { lines: number; errors: number }>();
  for (const record of records) {
    if (record.event) continue;
    const id = targetId(record);
    const total = totals.get(id) ?? { lines: 0, errors: 0 };
    total.lines++;
    if (record.level === "error") total.errors++;
    totals.set(id, total);
  }
  return (
    <div className="log-apps" role="group" aria-label="Apps">
      <button type="button" aria-pressed={!picked.length} onClick={() => onPick([])}>Todos</button>
      {[...labels].map(([id, { name, tone }]) => {
        const { lines, errors } = totals.get(id) ?? { lines: 0, errors: 0 };
        const on = picked.includes(id);
        return (
          <button key={id} type="button" data-app={tone} aria-pressed={on} title={`${name}: ${plural(lines, "linha", "linhas")}${errors ? `, ${plural(errors, "erro", "erros")}` : ""}`} onClick={() => onPick(on ? picked.filter((p) => p !== id) : [...picked, id])}>
            <i aria-hidden="true" /><span>{name}</span><small>{count(lines)}</small>{errors > 0 && <small className="bad">{count(errors)}<span className="sr-only"> com erro</span></small>}
          </button>
        );
      })}
    </div>
  );
}

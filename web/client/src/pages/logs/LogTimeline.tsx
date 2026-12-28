import type { ReactNode } from "react";
import { clock, dateTime, plural } from "@/lib/format.ts";
import type { Bucket } from "./records.ts";

interface Props {
  buckets: Bucket[];
  range?: { from: number; to: number };
  onPick: (range: { from: number; to: number } | undefined) => void;
}

/** Quando as linhas aconteceram. Um clique em uma coluna mostra só aquele trecho. */
export function LogTimeline({ buckets, range, onPick }: Props): ReactNode {
  if (buckets.length < 2) return null;
  const max = Math.max(...buckets.map((b) => b.error + b.warn + b.other));
  const sameDay = new Date(buckets[0]!.from).toDateString() === new Date(buckets.at(-1)!.from).toDateString();
  const label = sameDay ? clock : dateTime;
  return (
    <div className="log-timeline">
      <div className="log-buckets" role="group" aria-label="Linhas ao longo do tempo">
        {buckets.map((b) => {
          const total = b.error + b.warn + b.other;
          const picked = range !== undefined && b.from >= range.from && b.to <= range.to;
          const tip = `${label(b.from)}: ${plural(total, "linha", "linhas")}${b.error ? `, ${plural(b.error, "erro", "erros")}` : ""}${b.warn ? `, ${plural(b.warn, "aviso", "avisos")}` : ""}`;
          return (
            <button key={b.from} type="button" aria-label={tip} data-tip={tip} aria-pressed={picked} data-dim={(range && !picked) || undefined} disabled={!total} onClick={() => onPick(picked ? undefined : { from: b.from, to: b.to })}>
              {(["other", "warn", "error"] as const).map((kind) => b[kind] > 0 && <i key={kind} data-kind={kind} style={{ height: `${(b[kind] / max) * 100}%` }} />)}
            </button>
          );
        })}
      </div>
      <p className="chart-axis"><span>{label(buckets[0]!.from)}</span><span>{label(buckets.at(-1)!.to)}</span></p>
    </div>
  );
}

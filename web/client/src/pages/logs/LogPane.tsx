import { useMemo, useState, type ReactNode } from "react";
import type { LogTarget } from "@web/api.ts";
import { Icon } from "@/components/Icon.tsx";
import { targetId } from "@/lib/target.ts";
import type { LogEntry } from "@/live/useLive.ts";
import type { AppLabel } from "./appLabels.ts";
import { LogLines } from "./LogLines.tsx";
import { LEVEL_FILTERS, matcher, termsOf, type LogRecord } from "./records.ts";
import { useRecords } from "./useRecords.ts";

const NO_LABELS: ReadonlyMap<string, AppLabel> = new Map();
const nothing = () => {};

/** O log corrido de um app só, com a busca e a pausa dele, para caber ao lado de outras coisas. */
export function LogPane({ log, target, online }: { log: LogEntry[]; target: LogTarget; online: boolean }): ReactNode {
  const id = targetId(target);
  const [query, setQuery] = useState("");
  const [onlyErrors, setOnlyErrors] = useState(false);
  const [frozen, setFrozen] = useState<LogRecord[]>();
  const own = useMemo(() => log.filter((entry) => targetId(entry) === id), [log, id]);
  const targets = useMemo(() => [target], [id]);
  const live = useRecords(own, targets);
  const levels: string[] = LEVEL_FILTERS[onlyErrors ? "error" : "all"];
  const records = frozen ?? live;
  const shown = useMemo(() => records.filter(matcher(query)).filter((r) => levels.includes(r.level)), [records, query, levels]);
  const terms = useMemo(() => termsOf(query), [query]);
  const filtering = Boolean(query) || onlyErrors;
  return (
    <div className="log-pane">
      <div className="toolbar">
        <label className="log-search"><Icon name="search" /><input type="search" placeholder="Buscar no log" aria-label="Buscar no log" value={query} onChange={(e) => setQuery(e.target.value)} /></label>
        <label><input type="checkbox" checked={onlyErrors} onChange={(e) => setOnlyErrors(e.target.checked)} />Só erros</label>
      </div>
      <LogLines plain records={shown} labels={NO_LABELS} terms={terms} filtering={filtering} paused={frozen !== undefined} waiting={frozen !== undefined && live.at(-1)?.id !== frozen.at(-1)?.id}
        empty={!online ? "O log aparece quando o servidor se conectar." : filtering ? "Nenhuma linha com esses filtros." : "Nada no log ainda."}
        onFocused={nothing} onPause={(on) => setFrozen(on ? (frozen ?? live) : undefined)} onAround={nothing} onOnly={nothing} onHide={nothing} />
    </div>
  );
}

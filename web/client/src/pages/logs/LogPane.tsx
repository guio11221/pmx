import { useMemo, useState, type ReactNode } from "react";
import type { LogTarget } from "@web/api.ts";
import { Icon } from "@/components/Icon.tsx";
import { targetId } from "@/lib/target.ts";
import type { LogEntry } from "@/live/useLive.ts";
import { LogLines } from "./LogLines.tsx";
import { LEVEL_FILTERS, matcher, termsOf, type LevelFilter, type LogRecord } from "./records.ts";
import { useRecords } from "./useRecords.ts";

const NO_NAMES: ReadonlyMap<string, string> = new Map();
const nothing = () => {};

interface Props {
  log: LogEntry[];
  target: LogTarget;
  online: boolean;
  /** Com um campo de busca próprio. Sem ele, vale a busca de quem o usa. */
  search?: boolean;
  query?: string;
  level?: LevelFilter;
}

/** O log corrido de um app só, com a pausa dele, para caber ao lado de outras coisas. */
export function LogPane({ log, target, online, search, query = "", level = "all" }: Props): ReactNode {
  const id = targetId(target);
  const [typed, setTyped] = useState("");
  const [onlyErrors, setOnlyErrors] = useState(false);
  const [frozen, setFrozen] = useState<LogRecord[]>();
  const own = useMemo(() => log.filter((entry) => targetId(entry) === id), [log, id]);
  const targets = useMemo(() => [target], [id]);
  const live = useRecords(own, targets);
  const wanted = search ? typed : query;
  const levels: string[] = LEVEL_FILTERS[search && onlyErrors ? "error" : level];
  const records = frozen ?? live;
  const shown = useMemo(() => records.filter(matcher(wanted)).filter((r) => levels.includes(r.level)), [records, wanted, levels]);
  const terms = useMemo(() => termsOf(wanted), [wanted]);
  const filtering = Boolean(wanted) || levels.length < LEVEL_FILTERS.all.length;
  return (
    <div className="log-pane">
      {search && (
        <div className="toolbar">
          <label className="log-search"><Icon name="search" /><input type="search" placeholder="Buscar no log" aria-label="Buscar no log" value={typed} onChange={(e) => setTyped(e.target.value)} /></label>
          <label><input type="checkbox" checked={onlyErrors} onChange={(e) => setOnlyErrors(e.target.checked)} />Só erros</label>
        </div>
      )}
      <LogLines plain records={shown} names={NO_NAMES} terms={terms} filtering={filtering} paused={frozen !== undefined} waiting={frozen !== undefined && live.at(-1)?.id !== frozen.at(-1)?.id}
        empty={!online ? "O log aparece quando o servidor se conectar." : filtering ? "Nenhuma linha com esses filtros." : "Nada no log ainda."}
        onFocused={nothing} onPause={(on) => setFrozen(on ? (frozen ?? live) : undefined)} onAround={nothing} onOnly={nothing} onHide={nothing} />
    </div>
  );
}

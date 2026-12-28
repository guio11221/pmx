import { memo, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { clock } from "./format.ts";
import type { LogEntry } from "./useLive.ts";

/** Perto do fim ainda conta como no fim. */
const BOTTOM_PX = 24;

/** O log ao vivo. Acompanha o final, a não ser que a pessoa tenha rolado para cima. */
export const LogView = memo(function LogView({ log, online, showApp }: { log: LogEntry[]; online: boolean; showApp: boolean }): ReactNode {
  const [filter, setFilter] = useState("");
  const [onlyErrors, setOnlyErrors] = useState(false);
  const [following, setFollowing] = useState(true);
  const box = useRef<HTMLDivElement>(null);
  const filtering = filter !== "" || onlyErrors;
  const wanted = filter.toLowerCase();
  const lines = filtering ? log.filter((l) => (!onlyErrors || l.source === "error") && l.text.toLowerCase().includes(wanted)) : log;

  const toEnd = () => {
    if (box.current) box.current.scrollTop = box.current.scrollHeight;
  };
  // Antes de o navegador pintar, para a rolagem não tremer.
  useLayoutEffect(() => {
    if (following) toEnd();
  });

  const onScroll = () => {
    const { scrollHeight, scrollTop, clientHeight } = box.current!;
    setFollowing(scrollHeight - scrollTop - clientHeight < BOTTOM_PX);
  };
  const empty = !online ? "O log aparece quando o servidor se conectar." : filtering ? "Nenhuma linha com esse filtro." : "Nada no log ainda.";
  return (
    <section className="log-panel">
      <div className="toolbar">
        <input type="search" placeholder="Filtrar o log" aria-label="Filtrar o log" autoComplete="off" spellCheck={false} value={filter} onChange={(e) => setFilter(e.target.value)} />
        <label><input type="checkbox" checked={onlyErrors} onChange={(e) => setOnlyErrors(e.target.checked)} /> Só erros</label>
        <span className="muted">{filtering ? `${lines.length} de ${log.length} linhas` : `${log.length} linhas`}</span>
      </div>
      <div className="log-box">
        <div ref={box} className={showApp ? "log with-app" : "log"} tabIndex={0} role="log" aria-live="off" aria-label="Log" onScroll={onScroll}>
          {lines.map((line) => (
            <div key={line.id} className="log-line" data-source={line.source}>
              <span className="log-time">{line.at ? clock(line.at) : ""}</span>
              {showApp && <span className="log-app" title={line.key}>{line.key}</span>}
              <span className="log-text">{line.text || "\u200b"}</span>
            </div>
          ))}
          {!lines.length && <p className="log-empty">{empty}</p>}
        </div>
        {!following && <button type="button" className="log-live" onClick={() => { toEnd(); setFollowing(true); }}>Ir para o final</button>}
      </div>
    </section>
  );
});

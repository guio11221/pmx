import { useEffect, useRef, useState, type ReactNode } from "react";
import type { FileMatch, FileSearch } from "@pmx/link.ts";
import { Icon } from "@/components/Icon.tsx";
import { iconOf, kindOf } from "@/lib/fileKinds.ts";
import { joinPath, splitPath } from "@/lib/files.ts";
import { plural } from "@/lib/format.ts";
import { usePanel } from "@/live/PanelContext.ts";

export const OLD_SEARCH = "O PMX deste servidor é de uma versão anterior e ainda não busca arquivos. Atualize-o e rode: pmx link --restart";
const WAIT_MS = 350;

interface Props {
  machineId: string;
  root: string;
  hidden: boolean;
  onPick: (path: string, place: { line: number; column: number; length: number }) => void;
  onClose: () => void;
}

/** Procura um texto em todos os arquivos do projeto. Continua montado quando some, para os resultados não se perderem. */
export function SearchPanel({ machineId, root, hidden, onPick, onClose }: Props): ReactNode {
  const { askFile } = usePanel();
  const input = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [matchCase, setMatchCase] = useState(false);
  const [wholeWord, setWholeWord] = useState(false);
  const [again, setAgain] = useState(0);
  const [answer, setAnswer] = useState<{ query: string; result?: FileSearch; problem?: string }>();
  const [searching, setSearching] = useState(false);
  const wanted = query.trim() ? query : "";

  useEffect(() => { if (!hidden) input.current!.select(); }, [hidden]);
  useEffect(() => {
    setSearching(wanted !== "");
    if (!wanted) return setAnswer(undefined);
    let stale = false;
    const timer = setTimeout(() => {
      askFile<FileSearch | undefined>(machineId, { type: "search", path: root, query: wanted, matchCase, wholeWord })
        .then((result) => (result ? { result } : { problem: OLD_SEARCH }), (e: Error) => ({ problem: e.message }))
        .then((done) => { if (!stale) { setAnswer({ query: wanted, ...done }); setSearching(false); } });
    }, WAIT_MS);
    return () => { stale = true; clearTimeout(timer); };
  }, [askFile, machineId, root, wanted, matchCase, wholeWord, again]);

  const matches = answer?.result?.matches ?? [];
  const files = [...Map.groupBy(matches, ({ file }) => file)];
  return (
    <div className="file-search" hidden={hidden}>
      <div className="file-search-head">
        <div className="file-search-title"><b title={root}>Buscar em {splitPath(root).name || root}</b><button type="button" className="icon-button" aria-label="Fechar a busca" title="Fechar a busca" onClick={onClose}><Icon name="close" /></button></div>
        <div className="file-search-input">
          <input ref={input} type="search" placeholder="Texto nos arquivos" aria-label="Texto nos arquivos" maxLength={300} value={query} onChange={(e) => setQuery(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") setAgain((n) => n + 1); if (e.key === "Escape") onClose(); }} />
          <button type="button" className="icon-button" aria-label="Diferenciar maiúsculas" title="Diferenciar maiúsculas" aria-pressed={matchCase} onClick={() => setMatchCase(!matchCase)}>Aa</button>
          <button type="button" className="icon-button" aria-label="Palavra inteira" title="Palavra inteira" aria-pressed={wholeWord} onClick={() => setWholeWord(!wholeWord)}><u>ab</u></button>
        </div>
        <p role="status" className={answer?.problem ? "bad" : "muted"}>
          {searching ? "Buscando…" : answer?.problem ?? (answer?.result ? `${matches.length ? `${plural(matches.length, "linha", "linhas")} em ${plural(files.length, "arquivo", "arquivos")}` : "Nada achado"}${answer.result.cut ? ". Há mais: seja mais específico." : ""}` : "Não entra em node_modules, .git, vendor nem no que o build gera.")}
        </p>
      </div>
      <ul className="file-found">
        {files.map(([file, lines]) => {
          const { folder, name } = splitPath(joinPath(root, file));
          return (
            <li key={file}>
              <p title={file}><span className="file-icon" data-kind={kindOf(name)}><Icon name={iconOf(name)} /></span><b>{name}</b><small>{folder === root ? "" : file.slice(0, -name.length - 1)}</small></p>
              {lines.map((match) => <button key={match.line} type="button" onClick={() => onPick(joinPath(root, file), { line: match.line, column: match.column, length: answer!.query.length })}><span>{match.line}</span><Line match={match} length={answer!.query.length} /></button>)}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** A linha sem o recuo, com o que foi achado em destaque. */
function Line({ match: { text, at }, length }: { match: FileMatch; length: number }): ReactNode {
  const start = Math.min(at, text.length - text.trimStart().length);
  // Longe do começo, a coluna estreita cortaria justo o que interessa.
  const from = at - start > 24 ? at - 16 : start;
  return <code>{from > start && "…"}{text.slice(from, at)}<mark>{text.slice(at, at + length)}</mark>{text.slice(at + length)}</code>;
}

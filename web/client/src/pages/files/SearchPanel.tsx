import { useEffect, useRef, useState, type ReactNode } from "react";
import type { FileContent, FileMatch, FileSearch } from "@pmx/link.ts";
import { Icon } from "@/components/Icon.tsx";
import { iconOf, kindOf } from "@/lib/fileKinds.ts";
import { replaceIn } from "@/lib/codeSearch.ts";
import { drafts, joinPath, splitPath } from "@/lib/files.ts";
import { plural } from "@/lib/format.ts";
import { fileId } from "@/lib/openFiles.ts";
import { usePanel } from "@/live/PanelContext.ts";

export const OLD_SEARCH = "O PMX deste servidor é de uma versão anterior e ainda não busca arquivos. Atualize-o e rode: pmx link --restart";
const WAIT_MS = 350;

interface Props {
  machineId: string;
  root: string;
  hidden: boolean;
  /** Um nome para procurar já, vindo do editor. Cada pedido é um objeto novo. */
  seed?: { word: string };
  onPick: (path: string, place: { line: number; column: number; length: number }) => void;
  /** Trocou o texto nestes arquivos. */
  onReplaced: (paths: string[]) => void;
  onClose: () => void;
}

/** Procura um texto em todos os arquivos do projeto. Continua montado quando some, para os resultados não se perderem. */
export function SearchPanel({ machineId, root, hidden, seed, onPick, onReplaced, onClose }: Props): ReactNode {
  const { askFile, confirm, notify, fail } = usePanel();
  const input = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [matchCase, setMatchCase] = useState(false);
  const [wholeWord, setWholeWord] = useState(false);
  const [replacing, setReplacing] = useState(false);
  const [value, setValue] = useState("");
  const [working, setWorking] = useState(false);
  const [again, setAgain] = useState(0);
  const [answer, setAnswer] = useState<{ query: string; result?: FileSearch; problem?: string }>();
  const [searching, setSearching] = useState(false);
  const wanted = query.trim() ? query : "";

  useEffect(() => {
    if (!seed) return;
    setQuery(seed.word);
    setMatchCase(true);
    setWholeWord(true);
  }, [seed]);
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
  /** Cada arquivo é lido e gravado como no editor: guarda a versão anterior, e recusa o que mudou no meio. */
  const replace = async (names: string[]) => {
    const search = { query: answer!.query, matchCase, wholeWord };
    const paths = names.map((name) => joinPath(root, name));
    const unsaved = paths.filter((path) => drafts.has(fileId(machineId, path)));
    if (unsaved.length) return fail(`Salve ou descarte antes o que mudou em: ${unsaved.map((path) => splitPath(path).name).join(", ")}`);
    if (!(await confirm({ title: `Trocar em ${plural(paths.length, "arquivo", "arquivos")}?`, text: `“${search.query}” ${value ? `vira “${value}”` : "será apagado"} em todos os lugares ${paths.length === 1 ? `de ${splitPath(paths[0]!).name}` : "deles"}. ${names.length > 1 && answer!.result?.cut ? "A busca não mostrou tudo: o que ficou de fora continua como está. " : ""}O texto de antes fica em Versões anteriores, em cada arquivo.`, button: "Trocar" }))) return;
    setWorking(true);
    let total = 0;
    const done: string[] = [];
    const problems: string[] = [];
    for (const path of paths) {
      try {
        const { content, version } = await askFile<FileContent>(machineId, { type: "read", path });
        const { text, count } = replaceIn(content, search, value);
        if (!count) continue;
        await askFile(machineId, { type: "write", path, content: text, version });
        total += count;
        done.push(path);
      } catch (e) {
        problems.push(`${splitPath(path).name}: ${(e as Error).message}`);
      }
    }
    setWorking(false);
    if (problems.length) fail(problems.join("\n"));
    if (total) notify(`${plural(total, "troca", "trocas")} em ${plural(done.length, "arquivo", "arquivos")}`);
    onReplaced(done);
    setAgain((n) => n + 1);
  };
  return (
    <div className="file-search" hidden={hidden}>
      <div className="file-search-head">
        <div className="file-search-title"><b title={root}>Buscar em {splitPath(root).name || root}</b><button type="button" className="icon-button" aria-label="Fechar a busca" title="Fechar a busca" onClick={onClose}><Icon name="close" /></button></div>
        <div className="file-search-input">
          <button type="button" className="icon-button" aria-label="Trocar por outro texto" title="Trocar por outro texto" aria-expanded={replacing} onClick={() => setReplacing(!replacing)}><Icon name="chevron" /></button>
          <input ref={input} type="search" placeholder="Texto nos arquivos" aria-label="Texto nos arquivos" maxLength={300} value={query} onChange={(e) => setQuery(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") setAgain((n) => n + 1); if (e.key === "Escape") onClose(); }} />
          <button type="button" className="icon-button" aria-label="Diferenciar maiúsculas" title="Diferenciar maiúsculas" aria-pressed={matchCase} onClick={() => setMatchCase(!matchCase)}>Aa</button>
          <button type="button" className="icon-button" aria-label="Palavra inteira" title="Palavra inteira" aria-pressed={wholeWord} onClick={() => setWholeWord(!wholeWord)}><u>ab</u></button>
        </div>
        {replacing && (
          <div className="file-search-input">
            <input type="text" className="replace-value" placeholder="Trocar por" aria-label="Trocar por" maxLength={300} autoComplete="off" spellCheck={false} value={value} onChange={(e) => setValue(e.target.value)} />
            <button type="button" disabled={!files.length || searching || working} onClick={() => void replace(files.map(([file]) => file))}>{working ? "Trocando…" : "Trocar tudo"}</button>
          </div>
        )}
        <p role="status" className={answer?.problem ? "bad" : "muted"}>
          {searching ? "Buscando…" : answer?.problem ?? (answer?.result ? `${matches.length ? `${plural(matches.length, "linha", "linhas")} em ${plural(files.length, "arquivo", "arquivos")}` : "Nada achado"}${answer.result.cut ? ". Há mais: seja mais específico." : ""}` : "Não entra em node_modules, .git, vendor nem no que o build gera.")}
        </p>
      </div>
      <ul className="file-found">
        {files.map(([file, lines]) => {
          const { folder, name } = splitPath(joinPath(root, file));
          return (
            <li key={file}>
              <p title={file}><span className="file-icon" data-kind={kindOf(name)}><Icon name={iconOf(name)} /></span><b>{name}</b><small>{folder === root ? "" : file.slice(0, -name.length - 1)}</small>{replacing && <button type="button" className="link-button" disabled={searching || working} onClick={() => void replace([file])}>Trocar</button>}</p>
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

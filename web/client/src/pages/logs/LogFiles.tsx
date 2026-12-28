import { useEffect, useMemo, useState, type ReactNode } from "react";
import type { LinkManage, LogChunk, LogFileInfo, LogMatch, LogSearch } from "@pmx/link.ts";
import type { LogTarget } from "@web/api.ts";
import { Highlight } from "@/components/Highlight.tsx";
import { Icon } from "@/components/Icon.tsx";
import { Panel, Waiting } from "@/components/Panel.tsx";
import { Table } from "@/components/Table.tsx";
import { download, fileTime } from "@/lib/download.ts";
import type { AppLabel } from "./appLabels.ts";
import { dateTime, plural, splitKey } from "@/lib/format.ts";
import { targetId, type PlacedApp } from "@/lib/target.ts";
import { usePanel } from "@/live/PanelContext.ts";
import { useAppControls } from "@/live/useAppControls.ts";

interface Found {
  matches: LogMatch[];
  more: boolean;
  problem?: string;
}

const fileSize = (bytes: number) => (bytes < 1024 ** 2 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 ** 2).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} MB`);

/** O histórico em disco: busca em todos os arquivos de log, inclusive os antigos, e baixa os inteiros. */
export function LogFiles({ targets, labels }: { targets: LogTarget[]; labels: ReadonlyMap<string, AppLabel> }): ReactNode {
  const { machines, manage, fail } = usePanel();
  const { clearLogs } = useAppControls();
  const [query, setQuery] = useState("");
  const [onlyErrors, setOnlyErrors] = useState(false);
  const [searching, setSearching] = useState(false);
  const [found, setFound] = useState<{ query: string; onlyErrors: boolean; results: Map<string, Found> }>();
  const [files, setFiles] = useState<Array<{ target: LogTarget; file: LogFileInfo }>>();
  const [problem, setProblem] = useState("");
  const [downloading, setDownloading] = useState("");
  const [version, setVersion] = useState(0);
  const terms = useMemo(() => found?.query.split(/\s+/) ?? [], [found?.query]);
  const nameOf = (target: LogTarget) => labels.get(targetId(target))?.name ?? splitKey(target.key).name;

  const ask = async <T,>(target: LogTarget, request: LinkManage): Promise<T> => {
    const { errors, output } = await manage(target.machineId, target.key, request);
    if (errors.length || output === undefined) throw new Error(errors.join("\n") || "A máquina não respondeu.");
    return JSON.parse(output) as T;
  };

  const chosen = JSON.stringify(targets);
  useEffect(() => {
    let current = true;
    setFiles(undefined);
    setFound(undefined);
    setProblem("");
    void Promise.allSettled(targets.map(async (target) => (await ask<LogFileInfo[]>(target, { type: "log-files" })).map((file) => ({ target, file })))).then((results) => {
      if (!current) return;
      setFiles(results.flatMap((r) => (r.status === "fulfilled" ? r.value : [])));
      setProblem([...new Set(results.flatMap((r) => (r.status === "rejected" ? [(r.reason as Error).message] : [])))].join("\n"));
    });
    return () => { current = false; };
  }, [chosen, version]);

  const searchIn = async (target: LogTarget, text: string, errors: boolean, old: LogMatch[]): Promise<Found> => {
    try {
      const { matches, more } = await ask<LogSearch>(target, { type: "search-logs", query: text, onlyErrors: errors, skip: old.length });
      return { matches: [...old, ...matches], more };
    } catch (e) {
      return { matches: old, more: false, problem: (e as Error).message };
    }
  };
  const search = async () => {
    const text = query.trim();
    if (!text) return;
    setSearching(true);
    const results = await Promise.all(targets.map(async (t) => [targetId(t), await searchIn(t, text, onlyErrors, [])] as const));
    setFound({ query: text, onlyErrors, results: new Map(results) });
    setSearching(false);
  };
  const more = async (target: LogTarget) => {
    const id = targetId(target);
    const next = await searchIn(target, found!.query, found!.onlyErrors, found!.results.get(id)!.matches);
    setFound((old) => old && { ...old, results: new Map(old.results).set(id, next) });
  };
  const save = async (target: LogTarget, name: string) => {
    setDownloading(`${targetId(target)} ${name}`);
    try {
      const parts: string[] = [];
      for (let offset: number | undefined = 0; offset !== undefined;) {
        const chunk: LogChunk = await ask<LogChunk>(target, { type: "read-log", name, offset });
        parts.push(chunk.text);
        offset = chunk.next;
      }
      download(`${name.replace(/\.log(\.\d+)?$/, "$1")}-${fileTime()}.log`, parts.join(""));
    } catch (e) {
      fail((e as Error).message);
    } finally {
      setDownloading("");
    }
  };
  const placed = targets.flatMap((t): PlacedApp[] => {
    const machine = machines.find((m) => m.id === t.machineId);
    const app = machine?.apps.find((a) => a.key === t.key);
    return machine && app ? [{ machine, app }] : [];
  });
  const total = found ? [...found.results.values()].reduce((sum, r) => sum + r.matches.length, 0) : 0;

  return (
    <>
      <Panel title="Buscar no histórico">
        <form className="toolbar" onSubmit={(e) => { e.preventDefault(); void search(); }}>
          <label className="log-search"><Icon name="search" /><input type="search" placeholder="Palavras que a linha deve ter" aria-label="Buscar nos arquivos de log" value={query} onChange={(e) => setQuery(e.target.value)} /></label>
          <label><input type="checkbox" checked={onlyErrors} onChange={(e) => setOnlyErrors(e.target.checked)} />Só o arquivo de erros</label>
          <button type="submit" className="primary" disabled={!query.trim() || searching}>{searching ? "Buscando…" : "Buscar"}</button>
        </form>
        {!found && <p className="muted">Procura em todos os arquivos dos apps escolhidos, inclusive nos antigos, que não aparecem ao vivo.</p>}
        {found && !total && <p className="muted">Nenhuma linha com “{found.query}”.</p>}
        {found && targets.map((target) => {
          const result = found.results.get(targetId(target));
          if (!result || (!result.matches.length && !result.problem)) return null;
          return (
            <section key={targetId(target)} className="found">
              <h3>{nameOf(target)} <small>{plural(result.matches.length, "linha", "linhas")}{result.more && ", há mais antigas"}</small></h3>
              {result.problem && <p className="problem">{result.problem}</p>}
              {result.matches.map((m) => <Match key={`${m.file} ${m.line}`} match={m} terms={terms} />)}
              {result.more && <button type="button" onClick={() => void more(target)}>Mostrar mais antigas</button>}
            </section>
          );
        })}
      </Panel>
      <Panel title="Arquivos" tools={<button type="button" className="danger" disabled={!placed.length || placed.some((p) => !p.app.settings)} onClick={async () => { await clearLogs(placed); setVersion((v) => v + 1); }}>Limpar logs</button>}>
        {problem && <p className="problem">{problem}</p>}
        {!files ? <Waiting /> : (
          <Table titles={["App", "Arquivo", "O que tem", "Tamanho", "Última linha", ""]} empty="Nenhum arquivo de log ainda." rows={files.map(({ target, file }) => {
            const busy = downloading === `${targetId(target)} ${file.name}`;
            return [nameOf(target), <code>{file.name}</code>, file.source === "error" ? "erros" : "saída normal", fileSize(file.sizeBytes), <time>{dateTime(file.modifiedAt)}</time>,
              <button type="button" className="link-button" disabled={Boolean(downloading)} onClick={() => void save(target, file.name)}>{busy ? "Baixando…" : "Baixar"}</button>];
          })} />
        )}
      </Panel>
    </>
  );
}

function Match({ match, terms }: { match: LogMatch; terms: string[] }): ReactNode {
  return (
    <details className="match" data-error={match.source === "error" || undefined}>
      <summary><span className="muted">{match.file}:{match.line}</span><code><Highlight text={match.text} terms={terms} /></code></summary>
      <pre className="output">{match.before.map((line) => `${line}\n`)}<b>{match.text}{"\n"}</b>{match.after.join("\n")}</pre>
    </details>
  );
}

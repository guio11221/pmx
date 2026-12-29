import { useEffect, useMemo, useState, type ReactNode } from "react";
import type { LinkManage, LogChunk, LogFileInfo, LogMatch, LogSearch } from "@pmx/link.ts";
import type { LogTarget } from "@web/api.ts";
import { CodeText } from "@/components/CodeText.tsx";
import { Highlight } from "@/components/Highlight.tsx";
import { Icon } from "@/components/Icon.tsx";
import { Empty, Panel, Waiting } from "@/components/Panel.tsx";
import { Table } from "@/components/Table.tsx";
import { canDo } from "@/lib/access.ts";
import { download, fileTime } from "@/lib/download.ts";
import { dateTime, plural, splitKey } from "@/lib/format.ts";
import { bytes } from "@/lib/files.ts";
import { targetId, type PlacedApp } from "@/lib/target.ts";
import { usePanel } from "@/live/PanelContext.ts";
import { useAppControls } from "@/live/useAppControls.ts";
import type { AppLabel } from "./appLabels.ts";
import { LimitsDialog } from "./LimitsDialog.tsx";
import { LogFileView } from "./LogFileView.tsx";

interface Found {
  matches: LogMatch[];
  more: boolean;
  problem?: string;
}

const sizeOf = (files: Array<{ file: LogFileInfo }>) => files.reduce((sum, { file }) => sum + file.sizeBytes, 0);

/** O histórico em disco: busca em todos os arquivos de log, inclusive os antigos, e baixa os inteiros. */
export function LogFiles({ targets, labels }: { targets: LogTarget[]; labels: ReadonlyMap<string, AppLabel> }): ReactNode {
  const { machines, manage, confirm, notify, fail } = usePanel();
  const { clearLogs } = useAppControls();
  const [query, setQuery] = useState("");
  const [onlyErrors, setOnlyErrors] = useState(false);
  const [searching, setSearching] = useState(false);
  const [found, setFound] = useState<{ query: string; onlyErrors: boolean; results: Map<string, Found> }>();
  const [files, setFiles] = useState<Array<{ target: LogTarget; file: LogFileInfo }>>();
  const [problem, setProblem] = useState("");
  const [downloading, setDownloading] = useState("");
  const [version, setVersion] = useState(0);
  const [viewing, setViewing] = useState<{ target: LogTarget; file: LogFileInfo }>();
  const [limiting, setLimiting] = useState<LogTarget[]>();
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
  const readFrom = async (target: LogTarget, name: string, start: number): Promise<string> => {
    const parts: string[] = [];
    for (let offset: number | undefined = start; offset !== undefined;) {
      const chunk: LogChunk = await ask<LogChunk>(target, { type: "read-log", name, offset });
      parts.push(chunk.text);
      offset = chunk.next;
    }
    return parts.join("");
  };
  const remove = async (target: LogTarget, name: string) => {
    const inUse = !/\.\d+$/.test(name);
    if (!(await confirm({ title: inUse ? `Esvaziar ${name}?` : `Apagar ${name}?`, text: `${nameOf(target)} ${inUse ? "continua escrevendo nele, a partir do zero. " : "não usa mais este arquivo, que é uma cópia antiga. "}Não dá para desfazer.`, button: inUse ? "Esvaziar" : "Apagar" }))) return;
    const { errors } = await manage(target.machineId, target.key, { type: "delete-log", name });
    if (errors.length) return fail(errors.join("\n"));
    notify(inUse ? "Arquivo esvaziado" : "Arquivo apagado");
    setVersion((v) => v + 1);
  };
  const save = async (target: LogTarget, name: string) => {
    setDownloading(`${targetId(target)} ${name}`);
    try {
      download(`${name.replace(/\.log(\.\d+)?$/, "$1")}-${fileTime()}.log`, await readFrom(target, name, 0));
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

  const clear = async (apps: PlacedApp[]) => {
    await clearLogs(apps);
    setVersion((v) => v + 1);
  };
  const isPlace = (p: PlacedApp, t: LogTarget) => p.machine.id === t.machineId && p.app.key === t.key;
  /** Um PMX antigo só sabe limpar tudo. */
  const canLimit = (t: LogTarget) => machines.find((m) => m.id === t.machineId)?.terminal?.logs === true;
  const canManage = (t: LogTarget) => machines.some((m) => m.id === t.machineId && canDo(m, "manage", t.key));
  const limitable = targets.filter((t) => canManage(t) && canLimit(t));
  // O que ocupa mais vem antes.
  const groups = targets.map((target) => {
    const own = (files ?? []).filter((f) => targetId(f.target) === targetId(target)).map((f) => f.file);
    return { target, own, size: own.reduce((sum, f) => sum + f.sizeBytes, 0) };
  }).filter((g) => g.own.length).sort((a, b) => b.size - a.size);

  if (viewing) {
    const { target, file } = viewing;
    return <LogFileView key={`${targetId(target)} ${file.name}`} target={target} file={file} name={nameOf(target)} read={readFrom} onDownload={() => void save(target, file.name)} onClose={() => setViewing(undefined)} />;
  }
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
              {result.matches.map((m) => <Match key={`${m.file} ${m.line}`} match={m} target={target} terms={terms} />)}
              {result.more && <button type="button" onClick={() => void more(target)}>Mostrar mais antigas</button>}
            </section>
          );
        })}
      </Panel>
      <Panel title="Arquivos" amount={files && bytes(sizeOf(files))} tools={targets.some(canManage) && (
        <div className="buttons">
          <button type="button" disabled={!limitable.length} title={limitable.length ? undefined : "Atualize o PMX do servidor para mudar isto"} onClick={() => setLimiting(limitable)}>Quanto guardar</button>
          <button type="button" className="danger" disabled={!placed.length || placed.some((p) => !p.app.settings)} onClick={() => void clear(placed)}>Limpar logs</button>
        </div>
      )}>
        {problem && <p className="problem">{problem}</p>}
        {!files ? <Waiting /> : !files.length ? <Empty>Nenhum arquivo de log ainda.</Empty> : groups.map(({ target, own, size }) => (
          <details key={targetId(target)} className="log-files" open={groups.length === 1 || undefined}>
            <summary>
              <Icon name="chevron" /><b>{nameOf(target)}</b><span className="muted">{plural(own.length, "arquivo", "arquivos")}</span>
              <span className="log-size"><i style={{ width: `${(size / groups[0]!.size) * 100}%` }} /></span><span>{bytes(size)}</span>
            </summary>
            {canManage(target) && <div className="buttons">
              <button type="button" disabled={!canLimit(target)} onClick={() => setLimiting([target])}>Quanto guardar</button>
              <button type="button" className="danger" disabled={!placed.some((p) => isPlace(p, target) && p.app.settings)} onClick={() => void clear(placed.filter((p) => isPlace(p, target)))}>Limpar logs</button>
            </div>}
            <Table titles={["Arquivo", "O que tem", "Tamanho", "Última linha", ""]} empty="" rows={own.map((file) => [
              <button type="button" className="link-button" onClick={() => setViewing({ target, file })}><code>{file.name}</code></button>, file.source === "error" ? "erros" : "saída normal", bytes(file.sizeBytes), <time>{dateTime(file.modifiedAt)}</time>,
              <div className="file-actions">
                <button type="button" className="link-button" disabled={Boolean(downloading)} onClick={() => void save(target, file.name)}>{downloading === `${targetId(target)} ${file.name}` ? "Baixando…" : "Baixar"}</button>
                {canManage(target) && canLimit(target) && <button type="button" className="link-button bad" onClick={() => void remove(target, file.name)}>{/\.\d+$/.test(file.name) ? "Apagar" : "Esvaziar"}</button>}
              </div>,
            ])} />
          </details>
        ))}
      </Panel>
      {limiting && <LimitsDialog targets={limiting} onClose={() => setLimiting(undefined)} />}
    </>
  );
}

function Match({ match, target, terms }: { match: LogMatch; target: LogTarget; terms: string[] }): ReactNode {
  return (
    <details className="match" data-error={match.source === "error" || undefined}>
      <summary><span className="muted">{match.file}:{match.line}</span><code><Highlight text={match.text} terms={terms} /></code></summary>
      <pre className="output"><CodeText text={match.before.map((line) => `${line}\n`).join("")} target={target} /><b><CodeText text={match.text} target={target} />{"\n"}</b><CodeText text={match.after.join("\n")} target={target} /></pre>
    </details>
  );
}

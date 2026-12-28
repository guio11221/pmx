import { useEffect, useRef, useState, type ReactNode } from "react";
import { Icon } from "@/components/Icon.tsx";
import { Empty } from "@/components/Panel.tsx";
import { Segmented } from "@/components/Segmented.tsx";
import { count, plural } from "@/lib/format.ts";
import { useSaved } from "@/lib/saved.ts";
import { placedApps, targetId, targetOf } from "@/lib/target.ts";
import { issuesOf, usePanel } from "@/live/PanelContext.ts";
import { useAppControls } from "@/live/useAppControls.ts";
import { groupRows, matchesStatus, matchesText, sortRows, type Grouping, type Row, type Sorting, type StatusFilter } from "./processes.ts";
import { ProcessTable } from "./ProcessTable.tsx";
import { ServerCard } from "./ServerCard.tsx";

const FILTERS: Record<StatusFilter, string> = { all: "Todos", running: "Rodando", problem: "Com problema", stopped: "Parados" };
const GROUPINGS: Record<Grouping, string> = { project: "Projeto", server: "Servidor", none: "Nenhum" };
const isGrouping = (value: unknown): value is Grouping => typeof value === "string" && value in GROUPINGS;
const isSorting = (value: unknown): value is Sorting | null => value === null || (typeof value === "object" && "column" in value);

/** A central: todos os processos de todos os servidores, com os controles. */
export function ServersPage({ opened }: { opened?: string }): ReactNode {
  const { machines, issues } = usePanel();
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState<StatusFilter>("all");
  const [server, setServer] = useState<string>();
  const [grouping, setGrouping] = useSaved<Grouping>("pmx-grouping", "project", isGrouping);
  const [sorting, setSorting] = useSaved<Sorting | null>("pmx-sorting", null, isSorting);
  const [marked, setMarked] = useState<ReadonlySet<string>>(new Set());
  const search = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "/" || e.ctrlKey || (e.target as HTMLElement).closest("input, textarea, select, dialog")) return;
      e.preventDefault();
      search.current?.focus();
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, []);

  const rows: Row[] = placedApps(machines).map((placed) => ({ ...placed, id: targetId(targetOf(placed)), issues: issuesOf(issues, targetOf(placed)).length }));
  const chosen = machines.some((m) => m.id === server) ? server : undefined;
  const found = rows.filter((row) => (!chosen || row.machine.id === chosen) && matchesText(row, query));
  const shown = sortRows(found.filter((row) => matchesStatus(row, status)), sorting ?? undefined);
  // Só vale o que está à vista: ninguém deve parar um app que não está vendo.
  const selected = shown.filter((row) => marked.has(row.id));
  const options = Object.fromEntries((Object.keys(FILTERS) as StatusFilter[]).map((id) => [id, `${FILTERS[id]} ${count(found.filter((row) => matchesStatus(row, id)).length)}`])) as Record<StatusFilter, string>;
  const select = (ids: string[], on: boolean) => {
    const next = new Set(marked);
    for (const id of ids) if (on) next.add(id); else next.delete(id);
    setMarked(next);
  };
  return (
    <div className="processes">
      <h1 className="sr-only">Processos</h1>
      <div className="server-cards">
        {machines.map((m) => <ServerCard key={m.id} machine={m} chosen={chosen === m.id} onChoose={() => setServer(chosen === m.id ? undefined : m.id)} />)}
      </div>
      <div className="toolbar">
        <label className="log-search">
          <Icon name="search" />
          <input ref={search} type="search" placeholder="Buscar por nome, porta, PID ou comando" aria-label="Buscar processos" title="Atalho: /" value={query} onChange={(e) => setQuery(e.target.value)} />
        </label>
        <Segmented label="Situação" options={options} value={status} onChange={setStatus} />
        <div className="toolbar-end">
          <span className="muted">Agrupar por</span>
          <Segmented label="Agrupar por" options={GROUPINGS} value={grouping} onChange={setGrouping} />
        </div>
      </div>
      {shown.length > 0
        ? <ProcessTable groups={groupRows(shown, grouping)} grouping={grouping} sorting={sorting ?? undefined} onSort={(next) => setSorting(next ?? null)} selected={new Set(selected.map((r) => r.id))} onSelect={select} opened={opened} />
        : <section className="panel"><Empty>{rows.length ? <>Nenhum processo com esses filtros. <button type="button" onClick={() => { setQuery(""); setStatus("all"); setServer(undefined); }}>Limpar filtros</button></> : "Nenhum app para mostrar agora."}</Empty></section>}
      {selected.length > 0 && <SelectionBar rows={selected} onClear={() => setMarked(new Set())} />}
    </div>
  );
}

function SelectionBar({ rows, onClear }: { rows: Row[]; onClear: () => void }): ReactNode {
  const { start, stop, restart, clearLogs } = useAppControls();
  const { showLogs } = usePanel();
  const old = rows.some((r) => !r.app.settings);
  return (
    <div className="selection-bar" role="toolbar" aria-label="Ações sobre os selecionados">
      <strong>{plural(rows.length, "selecionado", "selecionados")}</strong>
      <button type="button" onClick={() => start(rows)}><Icon name="start" />Iniciar</button>
      <button type="button" onClick={() => restart(rows)}><Icon name="restart" />Reiniciar</button>
      <button type="button" onClick={() => stop(rows)}><Icon name="stop" />Parar</button>
      <button type="button" onClick={() => showLogs(rows.map(targetOf))}><Icon name="logs" />Logs juntos</button>
      <button type="button" className="danger" disabled={old} title={old ? "Há apps em um servidor desconectado ou com o PMX antigo" : undefined} onClick={() => clearLogs(rows)}><Icon name="trash" />Limpar logs</button>
      <button type="button" className="icon-button" aria-label="Desmarcar todos" title="Desmarcar todos" onClick={onClear}><Icon name="close" /></button>
    </div>
  );
}

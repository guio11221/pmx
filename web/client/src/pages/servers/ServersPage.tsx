import { useEffect, useRef, useState, type ReactNode } from "react";
import { Icon } from "@/components/Icon.tsx";
import { PageHead } from "@/components/PageHead.tsx";
import { Empty } from "@/components/Panel.tsx";
import { Segmented } from "@/components/Segmented.tsx";
import { StatusLabel } from "@/components/Status.tsx";
import { hasWholeServer } from "@/lib/access.ts";
import { count, plural } from "@/lib/format.ts";
import { placedApps } from "@/lib/target.ts";
import { usePanel } from "@/live/PanelContext.ts";
import { findAttention } from "@/pages/overview/Attention.tsx";
import { BackupNotices } from "@/pages/databases/BackupNotices.tsx";
import { SetupNotices } from "@/pages/project/SetupNotices.tsx";
import { SyncNotices } from "@/pages/sync/SyncNotices.tsx";
import { matchesStatus, matchesText, toRows, type StatusFilter } from "./processes.ts";
import { ServerBlock } from "./ServerBlock.tsx";

const FILTERS: Record<StatusFilter, string> = { all: "Todos", running: "Rodando", problem: "Com problema", stopped: "Parados" };

/** A central: um bloco por servidor, com os apps dele e os controles. */
export function ServersPage({ opened }: { opened?: string }): ReactNode {
  const { machines, issues, openConnect, openNewProject, user } = usePanel();
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState<StatusFilter>("all");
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

  const rows = toRows(placedApps(machines), issues);
  const attention = findAttention(machines, issues).length;
  const running = rows.filter(({ app }) => app.status === "online").length;
  const found = rows.filter((row) => matchesText(row, query));
  const shown = Map.groupBy(found.filter((row) => matchesStatus(row, status)), (row) => row.machine.id);
  // Com um filtro, um servidor sem nada para mostrar só atrapalharia.
  const filtering = query.trim() !== "" || status !== "all";
  const blocks = machines.filter((m) => !filtering || shown.has(m.id));
  const options = Object.fromEntries((Object.keys(FILTERS) as StatusFilter[]).map((id) => [id, `${FILTERS[id]} ${count(found.filter((row) => matchesStatus(row, id)).length)}`])) as Record<StatusFilter, string>;
  return (
    <div className="processes">
      <PageHead title="Processos" state={attention ? <a href="#/overview" title="Ver o que precisa de atenção"><StatusLabel kind="bad">{plural(attention, "item precisa", "itens precisam")} de atenção</StatusLabel></a> : <StatusLabel kind="ok">Tudo funcionando</StatusLabel>}
        note={`${count(running)} de ${plural(rows.length, "app", "apps")} rodando em ${plural(machines.length, "servidor", "servidores")}`}>
        {user.owner && <button type="button" onClick={openConnect}><Icon name="servers" />Conectar servidor</button>}
        {hasWholeServer(machines) && <button type="button" className="primary" onClick={() => openNewProject()}><Icon name="plus" />Novo projeto</button>}
      </PageHead>
      <SetupNotices />
      <BackupNotices />
      <SyncNotices />
      <div className="toolbar">
        <label className="log-search">
          <Icon name="search" />
          <input ref={search} type="search" placeholder="Buscar por nome, porta, PID ou comando" aria-label="Buscar processos" title="Atalho: /" value={query} onChange={(e) => setQuery(e.target.value)} />
        </label>
        <Segmented label="Situação" options={options} value={status} onChange={setStatus} />
      </div>
      <div className="server-blocks">
        {blocks.map((machine) => <ServerBlock key={machine.id} machine={machine} rows={shown.get(machine.id) ?? []} opened={opened} />)}
        {!blocks.length && <Empty>Nenhum processo com esses filtros. <button type="button" onClick={() => { setQuery(""); setStatus("all"); }}>Limpar filtros</button></Empty>}
      </div>
    </div>
  );
}

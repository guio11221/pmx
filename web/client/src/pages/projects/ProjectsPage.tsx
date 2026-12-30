import { useEffect, useRef, useState, type ReactNode } from "react";
import type { AppHours, AppUptime } from "@web/api.ts";
import { HourLegend } from "@/charts/HourMap.tsx";
import { Icon } from "@/components/Icon.tsx";
import { PageHead } from "@/components/PageHead.tsx";
import { Empty } from "@/components/Panel.tsx";
import { Segmented } from "@/components/Segmented.tsx";
import { hasWholeServer } from "@/lib/access.ts";
import { count, plural } from "@/lib/format.ts";
import { useApi } from "@/lib/useApi.ts";
import { usePanel } from "@/live/PanelContext.ts";
import { SetupNotices } from "@/pages/project/SetupNotices.tsx";
import { matchesStatus, matchesText, type StatusFilter } from "@/pages/servers/processes.ts";
import { groupProjects } from "./groupProjects.ts";
import { ProjectBlock } from "./ProjectBlock.tsx";

const FILTERS: Record<StatusFilter, string> = { all: "Todos", running: "Rodando", problem: "Com problema", stopped: "Parados" };

/** A central: um bloco por projeto, com a situação, a versão, o consumo e os apps dele. */
export function ProjectsPage({ opened }: { opened?: string }): ReactNode {
  const { machines, issues, issuesVersion, openNewProject } = usePanel();
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState<StatusFilter>("all");
  const search = useRef<HTMLInputElement>(null);
  const hours = useApi<AppHours[]>("/api/hours?days=1", issuesVersion).data;
  const uptime = useApi<AppUptime[]>("/api/uptime?days=1").data;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "/" || e.ctrlKey || (e.target as HTMLElement).closest("input, textarea, select, dialog")) return;
      e.preventDefault();
      search.current?.focus();
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, []);

  const projects = groupProjects(machines, issues);
  const rows = projects.flatMap((p) => p.rows);
  const found = rows.filter((row) => matchesText(row, query));
  const shown = new Set(found.filter((row) => matchesStatus(row, status)).map((row) => row.id));
  // O resumo do projeto continua sendo o do projeto inteiro. O filtro só escolhe as linhas.
  const blocks = projects.map((project) => ({ project, rows: project.rows.filter((row) => shown.has(row.id)) })).filter((b) => b.rows.length > 0);
  const options = Object.fromEntries((Object.keys(FILTERS) as StatusFilter[]).map((id) => [id, `${FILTERS[id]} ${count(found.filter((row) => matchesStatus(row, id)).length)}`])) as Record<StatusFilter, string>;
  return (
    <>
      <PageHead title="Projetos" note={`${plural(projects.length, "projeto", "projetos")}, com ${count(rows.filter(({ app }) => app.status === "online").length)} de ${plural(rows.length, "app", "apps")} rodando`}>
        {hasWholeServer(machines) && <button type="button" className="primary" onClick={() => openNewProject()}><Icon name="plus" />Novo projeto</button>}
      </PageHead>
      <SetupNotices />
      <div className="toolbar">
        <label className="log-search">
          <Icon name="search" />
          <input ref={search} type="search" placeholder="Nome, porta, PID ou comando" aria-label="Buscar projetos e apps" title="Atalho: /" value={query} onChange={(e) => setQuery(e.target.value)} />
        </label>
        <Segmented label="Situação dos apps" options={options} value={status} onChange={setStatus} />
        <HourLegend />
      </div>
      <div className="blocks">
        {blocks.map(({ project, rows }) => <ProjectBlock key={project.id} group={project} rows={rows} hours={hours} uptime={uptime} opened={opened} />)}
        {!blocks.length && (rows.length
          ? <Empty>Nenhum app com esses filtros. <button type="button" onClick={() => { setQuery(""); setStatus("all"); }}>Limpar filtros</button></Empty>
          : <Empty>Nenhum projeto ainda. Crie um por aqui ou rode <code>pmx start</code> na pasta dele, em um servidor conectado.</Empty>)}
      </div>
    </>
  );
}

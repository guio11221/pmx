import { useState, type ReactNode } from "react";
import type { AppHours, AppUptime, HourPoint, LogTarget, MachineInfo } from "@web/api.ts";
import { Chart } from "@/charts/Chart.tsx";
import { ErrorBars } from "@/charts/ErrorBars.tsx";
import { countErrors, daySpan, hourLabel, lastHours, sumErrors, sumHours } from "@/charts/hours.ts";
import { MIN_CPU_SCALE } from "@/charts/live.ts";
import { UptimeBars } from "@/charts/UptimeBars.tsx";
import { EventTable } from "@/components/EventTable.tsx";
import { Icon } from "@/components/Icon.tsx";
import { Menu } from "@/components/Menu.tsx";
import { OffNotice } from "@/components/OffNotice.tsx";
import { PageHead } from "@/components/PageHead.tsx";
import { Empty, Panel, Waiting } from "@/components/Panel.tsx";
import { Stat } from "@/components/Stat.tsx";
import { StatusLabel } from "@/components/Status.tsx";
import { isActive } from "@/lib/appStatus.ts";
import { count, megabytes, percent, plural, splitKey } from "@/lib/format.ts";
import { siteOf } from "@/lib/repos.ts";
import { appPath, PROJECT_PAGES, databasePath, projectPath, type ProjectPage as ProjectTab } from "@/lib/route.ts";
import { isInProject, placedApps } from "@/lib/target.ts";
import { recentHours, shareOf, uptimeText } from "@/lib/uptime.ts";
import { useApi } from "@/lib/useApi.ts";
import { usePanel } from "@/live/PanelContext.ts";
import type { LogEntry } from "@/live/useLive.ts";
import { useAppControls } from "@/live/useAppControls.ts";
import { LogExplorer } from "@/pages/logs/LogExplorer.tsx";
import { Attention, findAttention } from "@/pages/overview/Attention.tsx";
import { sortRows, toRows, type Sorting } from "@/pages/servers/processes.ts";
import { SyncNotices } from "@/pages/sync/SyncNotices.tsx";
import { ProcessTable } from "@/pages/servers/ProcessTable.tsx";
import { SelectionBar } from "@/pages/servers/ServersPage.tsx";
import { EnvTab } from "./EnvTab.tsx";
import { RemoveProjectDialog } from "./RemoveProjectDialog.tsx";

const TABS: Record<ProjectTab, string> = { dashboard: "Painel", logs: "Logs", env: "Variáveis" };
const RECENT_EVENTS = 8;
const UPTIME_DAYS = 30;

/** Um projeto inteiro: os apps dele, em todos os servidores, e o que precisa de atenção. */
export function ProjectPage({ project, tab, log, targets, opened }: { project: string; tab: ProjectTab; log: LogEntry[]; targets: LogTarget[]; opened?: string }): ReactNode {
  const { machines, issues, issuesVersion, openSync } = usePanel();
  const [removing, setRemoving] = useState<MachineInfo>();
  const { start, stop, restart } = useAppControls();
  const [sorting, setSorting] = useState<Sorting>();
  const [marked, setMarked] = useState<ReadonlySet<string>>(new Set());
  const usage = useApi<AppHours[]>("/api/hours?days=1", issuesVersion);
  const uptime = useApi<AppUptime[]>(`/api/uptime?days=${UPTIME_DAYS}`);

  const own = issues.filter((i) => isInProject(i.key, project));
  const rows = toRows(placedApps(machines).filter(({ app }) => isInProject(app.key, project)), own);
  if (!rows.length) return <Panel><Empty>Nenhum app do projeto {project} nos seus servidores. <a href="#/servers">Ver servidores</a></Empty></Panel>;

  const off = rows.every(({ app }) => app.off);
  const running = rows.filter(({ app }) => app.status === "online");
  const places = new Map(rows.map(({ machine }) => [machine.id, machine]));
  // O projeto só responde pelo que é dele: um servidor inteiro aparece na visão geral.
  const attention = findAttention([...places.values()].map((m) => ({ ...m, apps: m.apps.filter((a) => isInProject(a.key, project)), overLimits: m.overLimits.filter((o) => isInProject(o.key, project)) })), own);
  const requests = running.flatMap(({ app }) => app.inside?.http?.perMinute ?? []);
  const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);
  const hours = usage.data?.filter((a) => isInProject(a.key, project)).map((a) => a.hours);
  const errors = hours && sumErrors(hours);
  const shown = sortRows(rows, sorting);
  const selected = shown.filter((row) => marked.has(row.id));
  const select = (ids: string[], on: boolean) => setMarked((old) => new Set(on ? [...old, ...ids] : [...old].filter((id) => !ids.includes(id))));
  const head = (
    <>
      <PageHead trail={[{ label: "Processos", href: "#/servers" }]} title={project} state={<StatusLabel kind={off ? "off" : attention.length ? "bad" : running.length === rows.length ? "ok" : "off"}>{off ? "desligado" : attention.length ? "precisa de atenção" : running.length === rows.length ? "tudo rodando" : `${running.length} de ${rows.length} rodando`}</StatusLabel>} note={`${plural(rows.length, "app", "apps")} em ${[...places.values()].map((m) => m.name).join(", ")}`}>
        {running.length < rows.length && <button type="button" disabled={off} onClick={() => start(rows)}><Icon name="start" />Iniciar os parados</button>}
        {running.length > 0 && <button type="button" onClick={() => restart(rows.filter((r) => isActive(r.app)))}><Icon name="restart" />Reiniciar</button>}
        {running.length > 0 && <button type="button" onClick={() => stop(rows)}><Icon name="stop" />Parar</button>}
        <Menu label={`Ações de ${project}`} items={[...places.values()].flatMap((machine) => {
          const where = places.size > 1 ? ` em ${machine.name}` : "";
          const repo = machine.repos.find((r) => r.apps.some((key) => isInProject(key, project)));
          return [
            repo && { label: `Sincronizar com o ${siteOf(repo)}${where}`, icon: "sync" as const, onSelect: () => openSync({ machine, repo }) },
            repo && machine.terminal?.projects && { label: `Trocar de ramo${where}`, icon: "restart" as const, onSelect: () => openSync({ machine, repo }, true) },
            ...machine.databases.filter((db) => db.apps.some((key) => isInProject(key, project))).map((db) => ({ label: `Banco ${db.name}${where}`, icon: "database" as const, onSelect: () => { location.hash = databasePath(machine.id, db.id); } })),
            { label: `Remover o projeto${where}`, icon: "trash" as const, danger: true, disabled: off, onSelect: () => setRemoving(machine) },
          ];
        })} />
      </PageHead>
      {removing && <RemoveProjectDialog machine={removing} project={project} onClose={() => setRemoving(undefined)} />}
      <nav className="tabs" aria-label={`Telas de ${project}`}>
        {PROJECT_PAGES.map((page) => <a key={page} href={projectPath(project, page)} aria-current={tab === page ? "page" : undefined}>{TABS[page]}</a>)}
      </nav>
      <OffNotice machines={[...places.values()]} />
    </>
  );
  if (tab === "logs") return <>{head}<LogExplorer log={log} targets={targets} online={!off} /></>;
  if (tab === "env") return <>{head}<EnvTab project={project} /></>;
  return (
    <>
      {head}
      <SyncNotices project={project} />
      <div className="stats">
        <Stat label="Apps rodando" value={count(running.length)} note={`de ${count(rows.length)}`} />
        <Stat label="CPU somada" value={percent(sum(running.map((r) => r.app.cpuPercent)))} />
        <Stat label="Memória somada" value={megabytes(sum(running.map((r) => r.app.memoryBytes)))} />
        {requests.length > 0 && <Stat label="Pedidos por minuto" value={count(sum(requests))} />}
        <Stat label="Problemas em aberto" value={count(own.length)} bad={own.length > 0} />
        <Stat label="Erros em 24 horas" value={errors ? count(countErrors(lastHours(errors))) : "–"} />
      </div>
      {attention.length > 0 && <Panel title="Precisa de atenção" flush><Attention items={attention} /></Panel>}
      <Panel title="Apps" amount={plural(rows.length, "registro", "registros")} flush><ProcessTable groups={[{ id: project, title: "", rows: shown }]} grouping="project" sorting={sorting} onSort={setSorting} selected={new Set(selected.map((r) => r.id))} onSelect={select} opened={opened} /></Panel>
      <Panel title="Últimas 24 horas">{hours ? <DayCharts hours={hours} /> : <Waiting problem={usage.problem} />}</Panel>
      <div className="two">
        <Panel title="Erros por hora">{errors ? <ErrorBars points={errors} axis /> : <Waiting problem={usage.problem} />}</Panel>
        <Panel title="Disponibilidade" tools={<span className="muted">Últimos {UPTIME_DAYS} dias</span>}>
          {!uptime.data ? <Waiting problem={uptime.problem} /> : (
            <ul className="uptime-list">
              {rows.map(({ id, machine, app }) => {
                const own = uptime.data!.find((u) => u.machineId === machine.id && u.key === app.key)?.hours ?? [];
                return (
                  <li key={id}>
                    <p><a href={appPath(machine.id, app.key)}>{splitKey(app.key).name}</a>{places.size > 1 && <small> {machine.name}</small>}<strong>{uptimeText(shareOf(recentHours(own, UPTIME_DAYS * 24)))}</strong></p>
                    <UptimeBars hours={own} days={UPTIME_DAYS} />
                  </li>
                );
              })}
            </ul>
          )}
        </Panel>
      </div>
      <Panel title="Atividade recente" flush><EventTable project={project} limit={RECENT_EVENTS} /></Panel>
      {selected.length > 0 && <SelectionBar rows={selected} onClear={() => setMarked(new Set())} />}
    </>
  );
}

/** O consumo de todos os apps, somado em cada hora. */
function DayCharts({ hours }: { hours: HourPoint[][] }): ReactNode {
  if (!hours.flat().some((h) => h.cpu !== undefined)) return <Empty>Ainda não há medições. Elas são gravadas a cada minuto com o servidor conectado.</Empty>;
  const span = daySpan();
  const chart = (title: string, points: Array<{ at: number; value: number }>, min: number, format: (n: number) => string) => {
    const peak = Math.max(...points.map((p) => p.value));
    return <Chart title={title} current={format(points.at(-1)!.value)} note={`pico ${format(peak)}`} points={points} span={span} max={Math.max(min, peak) * 1.1} events={[]} format={format} formatTime={hourLabel} startLabel="24 horas atrás" />;
  };
  return (
    <div className="two">
      {chart("CPU média somada", sumHours(hours, (h) => h.cpu), MIN_CPU_SCALE, percent)}
      {chart("Memória máxima somada", sumHours(hours, (h) => h.memory), 0, megabytes)}
    </div>
  );
}

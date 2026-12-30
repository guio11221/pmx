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
import { Segmented } from "@/components/Segmented.tsx";
import { Stat } from "@/components/Stat.tsx";
import { StatusLabel } from "@/components/Status.tsx";
import { useOpenIde } from "@/components/useOpenIde.tsx";
import { canDo } from "@/lib/access.ts";
import { isActive } from "@/lib/appStatus.ts";
import { whyNoFiles } from "@/lib/files.ts";
import { projectAround } from "@/lib/projectRoot.ts";
import { count, megabytes, percent, plural, splitKey } from "@/lib/format.ts";
import { siteOf } from "@/lib/repos.ts";
import { appPath, PROJECT_PAGES, databasePath, projectPath, serverPath, type ProjectPage as ProjectTab, openPage } from "@/lib/route.ts";
import { isInProject, placedApps, targetId, targetOf } from "@/lib/target.ts";
import { recentHours, shareOf, uptimeText } from "@/lib/uptime.ts";
import { useApi } from "@/lib/useApi.ts";
import { usePanel } from "@/live/PanelContext.ts";
import type { LogEntry } from "@/live/useLive.ts";
import { useAppControls } from "@/live/useAppControls.ts";
import { appLabels } from "@/pages/logs/appLabels.ts";
import { LogExplorer } from "@/pages/logs/LogExplorer.tsx";
import { Attention, findAttention } from "@/pages/overview/Attention.tsx";
import { sortRows, toRows, type Sorting } from "@/pages/servers/processes.ts";
import { repoOf, stateOfRows } from "@/pages/projects/groupProjects.ts";
import { SyncNotices } from "@/pages/sync/SyncNotices.tsx";
import { ProcessTable } from "@/pages/servers/ProcessTable.tsx";
import { SelectionBar } from "@/pages/servers/SelectionBar.tsx";
import { EnvTab } from "./EnvTab.tsx";
import { ProjectFacts } from "./ProjectFacts.tsx";
import { RemoveProjectDialog } from "./RemoveProjectDialog.tsx";

const TABS: Record<ProjectTab, string> = { dashboard: "Painel", logs: "Logs", env: "Variáveis" };
const RECENT_EVENTS = 8;
const UPTIME_DAYS = 30;
const RANGES = { day: "24 horas", week: "7 dias" };
const DAYS: Record<keyof typeof RANGES, number> = { day: 1, week: 7 };

/** Um projeto de um servidor: os apps dele e o que precisa de atenção. O de mesmo nome em outro servidor tem a própria página. */
export function ProjectPage({ machine, project, tab, log, targets, opened }: { machine: MachineInfo; project: string; tab: ProjectTab; log: LogEntry[]; targets: LogTarget[]; opened?: string }): ReactNode {
  const { issues, issuesVersion, openSync } = usePanel();
  const { openIde, view: ideView } = useOpenIde();
  const [removing, setRemoving] = useState(false);
  const { start, stop, restart } = useAppControls();
  const [sorting, setSorting] = useState<Sorting>();
  const [marked, setMarked] = useState<ReadonlySet<string>>(new Set());
  const [range, setRange] = useState<keyof typeof RANGES>("day");
  const [picked, setPicked] = useState("");
  const days = DAYS[range];
  const usage = useApi<AppHours[]>(`/api/hours?days=${days}`, issuesVersion);
  const uptime = useApi<AppUptime[]>(`/api/uptime?days=${UPTIME_DAYS}`);

  const own = issues.filter((i) => i.machineId === machine.id && isInProject(i.key, project));
  const rows = toRows(placedApps([machine]).filter(({ app }) => isInProject(app.key, project)), own);
  if (!rows.length) return <Panel><Empty>Nenhum app do projeto {project} em {machine.name}. <a href="/projects">Ver os projetos</a></Empty></Panel>;

  const off = rows.every(({ app }) => app.off);
  const running = rows.filter(({ app }) => app.status === "online");
  // O projeto só responde pelo que é dele: um servidor inteiro aparece na visão geral.
  const attention = findAttention([{ ...machine, apps: rows.map((r) => r.app), overLimits: machine.overLimits.filter((o) => isInProject(o.key, project)) }], own);
  const requests = running.flatMap(({ app }) => app.inside?.http?.perMinute ?? []);
  const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);
  const labels = appLabels([machine], rows.map(targetOf));
  const chosen = labels.has(picked) ? picked : "";
  const measured = usage.data?.filter((a) => a.machineId === machine.id && isInProject(a.key, project));
  const hours = measured?.filter((a) => !chosen || targetId(a) === chosen).map((a) => a.hours);
  const errors = hours && sumErrors(hours);
  const dayErrors = measured && countErrors(lastHours(sumErrors(measured.map((a) => a.hours))));
  const placed = repoOf(machine, project);
  const repo = placed?.repo;
  const state = stateOfRows(rows);
  const shown = sortRows(rows, sorting);
  const selected = shown.filter((row) => marked.has(row.id));
  const select = (ids: string[], on: boolean) => setMarked((old) => new Set(on ? [...old, ...ids] : [...old].filter((id) => !ids.includes(id))));
  const operates = canDo(machine, "operate", project);
  const wholeServer = canDo(machine, "full");
  const cwd = rows.find(({ app }) => app.cwd)?.app.cwd;
  const folder = cwd && !whyNoFiles(machine) ? projectAround(machine, cwd) ?? cwd : undefined;
  const head = (
    <>
      <PageHead trail={[{ label: "Projetos", href: "/projects" }]} title={project} state={<StatusLabel kind={state.kind}>{state.label}</StatusLabel>} note={<>{plural(rows.length, "app", "apps")} no servidor <a href={serverPath(machine.id)}>{machine.name}</a></>}>
        {folder && <button type="button" onClick={() => openIde({ machineId: machine.id, folder })}><Icon name="open-out" />Abrir na IDE</button>}
        {operates && running.length < rows.length && <button type="button" disabled={off} onClick={() => start(rows)}><Icon name="start" />Iniciar os parados</button>}
        {operates && running.length > 0 && <button type="button" onClick={() => restart(rows.filter((r) => isActive(r.app)))}><Icon name="restart" />Reiniciar</button>}
        {operates && running.length > 0 && <button type="button" onClick={() => stop(rows)}><Icon name="stop" />Parar</button>}
        {(repo || wholeServer) && <Menu label={`Ações de ${project}`} items={[
          repo && { label: `Sincronizar com o ${siteOf(repo)}`, icon: "sync" as const, onSelect: () => openSync({ machine, repo }) },
          repo && machine.terminal?.projects && { label: "Trocar de ramo", icon: "restart" as const, onSelect: () => openSync({ machine, repo }, true) },
          ...machine.databases.filter((db) => db.apps.some((key) => isInProject(key, project))).map((db) => ({ label: `Banco ${db.name}`, icon: "database" as const, onSelect: () => { openPage(databasePath(machine.id, db.id)); } })),
          wholeServer && { label: "Remover o projeto", icon: "trash" as const, danger: true, disabled: off, onSelect: () => setRemoving(true) },
        ]} />}
      </PageHead>
      {ideView}
      {removing && <RemoveProjectDialog machine={machine} project={project} onClose={() => setRemoving(false)} />}
      <nav className="tabs" aria-label={`Telas de ${project}`}>
        {PROJECT_PAGES.filter((page) => page !== "env" || wholeServer).map((page) => <a key={page} href={projectPath(machine.id, project, page)} aria-current={tab === page ? "page" : undefined}>{TABS[page]}</a>)}
      </nav>
      <OffNotice machines={[machine]} />
    </>
  );
  if (tab === "logs") return <>{head}<LogExplorer log={log} targets={targets} online={!off} /></>;
  if (tab === "env") return <>{head}<EnvTab machine={machine} project={project} /></>;
  return (
    <>
      {head}
      <SyncNotices place={{ machineId: machine.id, project }} />
      <div className="stats">
        <Stat label="Apps rodando" value={count(running.length)} note={`de ${count(rows.length)}`} />
        <Stat label="CPU" value={percent(state.cpu)} />
        <Stat label="Memória" value={megabytes(state.memory)} />
        {requests.length > 0 && <Stat label="Pedidos por minuto" value={count(sum(requests))} />}
        <Stat label="Erros em 24 horas" value={dayErrors === undefined ? "–" : count(dayErrors)} bad={Boolean(dayErrors)} href="/issues" />
      </div>
      {attention.length > 0 && <Panel title="Precisa de atenção" flush><Attention items={attention} /></Panel>}
      <Panel title="Apps" flush><ProcessTable rows={shown} sorting={sorting} onSort={setSorting} selected={new Set(selected.map((r) => r.id))} onSelect={select} opened={opened} /></Panel>
      <Panel title="Sobre o projeto"><ProjectFacts machine={machine} project={project} rows={rows} placed={placed} /></Panel>
      <Panel title="Consumo" tools={
        <div className="panel-tools">
          {rows.length > 1 && <select aria-label="App" value={chosen} onChange={(e) => setPicked(e.target.value)}><option value="">Todos somados</option>{[...labels].map(([id, { name }]) => <option key={id} value={id}>{name}</option>)}</select>}
          <Segmented label="Período" options={RANGES} value={range} onChange={setRange} />
        </div>}>{hours ? <UsageCharts hours={hours} days={days} /> : <Waiting problem={usage.problem} />}</Panel>
      <div className="two">
        <Panel title="Erros nos logs" tools={<span className="muted">{days === 1 ? "Últimas 24 horas" : `Últimos ${days} dias`}</span>}>{errors ? <ErrorBars points={errors} days={days} axis /> : <Waiting problem={usage.problem} />}</Panel>
        <Panel title="Disponibilidade" tools={<span className="muted">Últimos {UPTIME_DAYS} dias</span>}>
          {!uptime.data ? <Waiting problem={uptime.problem} /> : (
            <ul className="uptime-list">
              {rows.map(({ id, app }) => {
                const own = uptime.data!.find((u) => u.machineId === machine.id && u.key === app.key)?.hours ?? [];
                return (
                  <li key={id}>
                    <p><a href={appPath(machine.id, app.key)}>{splitKey(app.key).name}</a><strong>{uptimeText(shareOf(recentHours(own, UPTIME_DAYS * 24)))}</strong></p>
                    <UptimeBars hours={own} days={UPTIME_DAYS} />
                  </li>
                );
              })}
            </ul>
          )}
        </Panel>
      </div>
      <Panel title="Atividade recente" flush><EventTable place={{ machineId: machine.id, project }} limit={RECENT_EVENTS} /></Panel>
      {selected.length > 0 && <SelectionBar rows={selected} onClear={() => setMarked(new Set())} />}
    </>
  );
}

/** CPU e memória em cada hora, somadas entre os apps escolhidos. */
function UsageCharts({ hours, days }: { hours: HourPoint[][]; days: number }): ReactNode {
  if (!hours.flat().some((h) => h.cpu !== undefined)) return <Empty>Ainda não há medições. Elas são gravadas a cada minuto com o servidor conectado.</Empty>;
  const span = daySpan(days);
  const chart = (title: string, points: Array<{ at: number; value: number }>, min: number, format: (n: number) => string) => {
    const peak = Math.max(...points.map((p) => p.value));
    return <Chart title={title} current={format(points.at(-1)!.value)} note={`pico ${format(peak)}`} points={points} span={span} max={Math.max(min, peak)} events={[]} format={format} formatTime={hourLabel} startLabel={days === 1 ? "24 h atrás" : `${days} dias atrás`} />;
  };
  return (
    <div className="two">
      {chart("CPU média", sumHours(hours, (h) => h.cpu), MIN_CPU_SCALE, percent)}
      {chart("Memória máxima", sumHours(hours, (h) => h.memory), 0, megabytes)}
    </div>
  );
}

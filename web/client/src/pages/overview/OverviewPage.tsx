import { useState, type ReactNode } from "react";
import type { AppHours, AppUptime } from "@web/api.ts";
import { ErrorColumns } from "@/charts/ErrorBars.tsx";
import { UptimeTrack } from "@/charts/UptimeBars.tsx";
import { EventTable } from "@/components/EventTable.tsx";
import { PageHead } from "@/components/PageHead.tsx";
import { Empty, Panel, Waiting } from "@/components/Panel.tsx";
import { Segmented } from "@/components/Segmented.tsx";
import { Delta, Stat } from "@/components/Stat.tsx";
import { StatusLabel } from "@/components/Status.tsx";
import { count, duration, megabytes, percent, plural } from "@/lib/format.ts";
import { serverPath } from "@/lib/route.ts";
import { useSaved } from "@/lib/saved.ts";
import { shareOf, uptimeText } from "@/lib/uptime.ts";
import { useApi } from "@/lib/useApi.ts";
import { usePanel } from "@/live/PanelContext.ts";
import { ServerMeters, ServerStatus } from "@/pages/servers/ServerStatus.tsx";
import { SyncNotices } from "@/pages/sync/SyncNotices.tsx";
import { Attention, findAttention } from "./Attention.tsx";
import { appsHealth, cellsOf, daysToLoad, isBad, PERIODS, previousTotals, projectsHealth, slotsOf, totalTime, type AppHealth, type Period } from "./health.ts";
import { ProjectHealthList } from "./ProjectHealthList.tsx";
import { Ranking } from "./Ranking.tsx";

const RECENT_EVENTS = 6;
const isPeriod = (value: unknown): value is Period => typeof value === "string" && value in PERIODS;

/** Como os projetos se saíram no período. O que acontece agora fica na tela inicial. */
export function OverviewPage(): ReactNode {
  const { machines, issues, issuesVersion } = usePanel();
  const [period, setPeriod] = useSaved<Period>("pmx-overview-period", "day", isPeriod);
  const hours = useApi<AppHours[]>(`/api/hours?days=${daysToLoad(period)}`, issuesVersion);
  const uptime = useApi<AppUptime[]>(`/api/uptime?days=${daysToLoad(period)}`);
  const loaded = hours.data && uptime.data ? { hours: hours.data, uptime: uptime.data } : undefined;
  const problem = hours.problem ?? uptime.problem;

  const slots = slotsOf(period);
  const apps = appsHealth(machines, slots[0]!.at, uptime.data ?? [], hours.data ?? []);
  const projects = projectsHealth(apps, slots, uptime.data ?? [], hours.data ?? []);
  const troubled = projects.filter(isBad).length;
  const attention = findAttention(machines, issues);
  const startLabel = `${PERIODS[period]} atrás`;
  return (
    <>
      <PageHead
        icon="overview" title="Visão geral"
        state={projects.length > 0 && <StatusLabel kind={troubled ? "bad" : attention.length ? "wait" : "ok"}>{troubled ? `${plural(troubled, "projeto", "projetos")} com problema agora` : attention.length ? "Projetos no ar, com pontos de atenção" : "Todos os projetos estão bem"}</StatusLabel>}
        note={`${plural(projects.length, "projeto", "projetos")} e ${plural(apps.length, "app", "apps")} em ${plural(machines.length, "servidor", "servidores")}`}>
        <Segmented label="Período" options={PERIODS} value={period} onChange={setPeriod} />
      </PageHead>
      <SyncNotices />
      <PeriodStats period={period} loaded={loaded} apps={apps} openIssues={issues.length} />
      <Panel title="Saúde dos projetos" tools={<TrackLegend />} flush>
        {!loaded ? <Waiting problem={problem} /> : projects.length ? <ProjectHealthList projects={projects} startLabel={startLabel} /> : <Empty>Nenhum app ainda. Inicie um com <code>pmx start</code> em um servidor conectado.</Empty>}
      </Panel>
      <div className="overview-grid">
        <Panel title="Precisa de atenção" flush><Attention items={attention} /></Panel>
        <Panel title="Servidores" tools={<a href="#/servers">Ver processos</a>} flush>
          <ul className="server-list">
            {machines.map((machine) => (
              <li key={machine.id}>
                <header><h3><a href={serverPath(machine.id)}>{machine.name}</a></h3><ServerStatus machine={machine} /></header>
                <ServerMeters machine={machine} />
              </li>
            ))}
          </ul>
        </Panel>
      </div>
      <div className="two">
        <Panel title="Onde estão os erros" tools={<a href="#/issues">Ver problemas</a>}>
          {loaded ? <><ErrorColumns cells={cellsOf(slots, [], loaded.hours)} startLabel={startLabel} /><Ranking apps={apps} read={(a) => a.errors} format={(n) => plural(n, "erro", "erros")} bad /></> : <Waiting problem={problem} />}
        </Panel>
        {loaded ? <Consumers apps={apps} /> : <Panel title="Quem mais consome"><Waiting problem={problem} /></Panel>}
      </div>
      <Panel title="Atividade recente" tools={<a href="#/events">Ver todos</a>}><EventTable limit={RECENT_EVENTS} /></Panel>
    </>
  );
}

interface StatsProps {
  period: Period;
  loaded?: { hours: AppHours[]; uptime: AppUptime[] };
  apps: AppHealth[];
  openIssues: number;
}

/** Os números do período, cada um com a diferença para o período anterior, se houver. */
function PeriodStats({ period, loaded, apps, openIssues }: StatsProps): ReactNode {
  const slots = slotsOf(period);
  const cells = loaded && cellsOf(slots, loaded.uptime, loaded.hours);
  const before = loaded && previousTotals(slots, loaded.uptime, loaded.hours);
  const share = cells && shareOf(cells);
  const down = cells ? totalTime(cells).down : 0;
  const errors = cells?.reduce((sum, c) => sum + c.errors, 0) ?? 0;
  const worst = apps.filter((a) => a.down > 0).sort((a, b) => b.down - a.down)[0];
  const past = period === "day" ? "as 24 horas anteriores" : `os ${PERIODS[period]} anteriores`;
  return (
    <div className="stats">
      <Stat icon="check" label="Disponibilidade" value={uptimeText(share)}>
        {cells && <UptimeTrack cells={cells} label={`Todos os apps: ${uptimeText(share)} do tempo no ar`} />}
        {before?.share !== undefined && share !== undefined && <Delta now={share} before={before.share} format={points} past={past} moreIsBetter />}
      </Stat>
      <Stat icon="events" label="Tempo fora do ar" value={!cells ? "–" : down ? duration(down * 1000) : "Nenhum"}>
        <p className="stat-foot">{worst ? <>A maior parte em <b>{worst.key}</b></> : "Somando todos os apps"}</p>
        {before && <Delta now={down} before={before.down} format={(s) => duration(s * 1000)} past={past} />}
      </Stat>
      <Stat icon="logs" label="Erros nos logs" value={cells ? count(errors) : "–"}>
        <p className="stat-foot">{plural(apps.filter((a) => a.errors > 0).length, "app com erros", "apps com erros")}</p>
        {before && <Delta now={errors} before={before.errors} format={count} past={past} />}
      </Stat>
      <Stat icon="issues" label="Problemas em aberto" value={count(openIssues)} bad={openIssues > 0} href="#/issues"><p className="stat-foot">{openIssues ? "Erros iguais contam como um" : "Nada para resolver"}</p></Stat>
    </div>
  );
}

const points = (n: number): string => `${n.toLocaleString("pt-BR", { maximumFractionDigits: 2 })} p.p.`;
const MEASURES = { cpu: "CPU média", memory: "Pico de memória" };

function Consumers({ apps }: { apps: AppHealth[] }): ReactNode {
  const [measure, setMeasure] = useState<keyof typeof MEASURES>("cpu");
  return (
    <Panel title="Quem mais consome" tools={<Segmented label="Medida" options={MEASURES} value={measure} onChange={setMeasure} />}>
      {apps.some((a) => a.cpu !== undefined)
        ? <Ranking apps={apps} read={(a) => a[measure]} format={measure === "cpu" ? percent : megabytes} />
        : <Empty>Ainda não há medições neste período.</Empty>}
    </Panel>
  );
}

function TrackLegend(): ReactNode {
  return (
    <p className="legend track-legend">
      <span><i data-level="up" />no ar</span><span><i data-level="shaky" />queda curta</span><span><i data-level="error" />fora por mais tempo</span><span><i data-level="none" />sem medição</span>
    </p>
  );
}

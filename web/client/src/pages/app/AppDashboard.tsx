import type { ReactNode } from "react";
import type { AppHours } from "@web/api.ts";
import { ErrorBars } from "@/charts/ErrorBars.tsx";
import { HourLegend, WeekMap } from "@/charts/HourMap.tsx";
import { liveSpan, liveUsage } from "@/charts/live.ts";
import { Plot } from "@/charts/Plot.tsx";
import { AppFacts } from "@/components/AppFacts.tsx";
import { MetricGrid, nodeMetrics, ownMetrics } from "@/components/MetricGrid.tsx";
import { Panel, Waiting } from "@/components/Panel.tsx";
import { ProcessList } from "@/components/ProcessList.tsx";
import { Stat } from "@/components/Stat.tsx";
import { Status } from "@/components/Status.tsx";
import { Table } from "@/components/Table.tsx";
import { count, duration, megabytes, percent } from "@/lib/format.ts";
import { describeLimit } from "@/lib/limits.ts";
import { appPath } from "@/lib/route.ts";
import { placedApps, targetOf, type PlacedApp } from "@/lib/target.ts";
import { useApi } from "@/lib/useApi.ts";
import { issuesOf, usePanel } from "@/live/PanelContext.ts";
import { SyncNotices } from "@/pages/sync/SyncNotices.tsx";
import { Availability } from "./Availability.tsx";
import { Consumption } from "./Consumption.tsx";

export function AppDashboard({ machine, app }: PlacedApp): ReactNode {
  const { machines, issuesVersion } = usePanel();
  const target = new URLSearchParams({ machineId: machine.id, key: app.key });
  const { data, problem } = useApi<AppHours[]>(`/api/hours?days=7&${target}`, issuesVersion);
  const over = machine.overLimits.filter((o) => o.key === app.key);
  const week = data?.[0]?.hours ?? [];
  const elsewhere = placedApps(machines).filter((other) => other.app.key === app.key && other.machine.id !== machine.id);
  return (
    <>
      {app.error && <p className="problem">{app.error}</p>}
      {over.length > 0 && <p className="problem">{`Acima do limite. ${over.map(describeLimit).join("\n")}`}</p>}
      <SyncNotices app={{ machine, app }} />
      <NowStats machine={machine} app={app} />
      <Consumption machine={machine} app={app} />
      {app.status === "online" && app.inside && (
        <Panel title="Agora, por dentro" tools={<a href={appPath(machine.id, app.key, "actions")}>Ações e perfis</a>}>
          <MetricGrid items={[...nodeMetrics(app.inside), ...ownMetrics(app.inside)]} />
        </Panel>
      )}
      <Panel title="Últimos 7 dias" tools={<HourLegend />}>{data ? <WeekMap points={week} /> : <Waiting problem={problem} />}</Panel>
      <Availability machine={machine} app={app} />
      <div className="two">
        <Panel title="Erros nas últimas 24 horas" tools={<a href={appPath(machine.id, app.key, "issues")}>Ver problemas</a>}>{data ? <ErrorBars points={week} axis /> : <Waiting problem={problem} />}</Panel>
        <Panel title="Processos">
          <ProcessList machine={machine} app={app} />
        </Panel>
      </div>
      <Panel title="Detalhes"><AppFacts app={app} /></Panel>
      {elsewhere.length > 0 && (
        <Panel title="Em outros servidores">
          <Table titles={["Servidor", "Situação", "CPU", "Memória"]} empty="" rows={elsewhere.map((other) => [
            <a href={appPath(other.machine.id, app.key)}>{other.machine.name}</a>, <Status app={other.app} />, percent(other.app.cpuPercent), megabytes(other.app.memoryBytes),
          ])} />
        </Panel>
      )}
    </>
  );
}

/** Os números do momento, com os últimos cinco minutos embaixo. */
function NowStats({ machine, app }: PlacedApp): ReactNode {
  const { issues } = usePanel();
  const online = app.status === "online";
  const span = liveSpan(machine);
  const usage = liveUsage({ machine, app });
  const problems = issuesOf(issues, targetOf({ machine, app })).length;
  return (
    <div className="stats">
      <Stat label="CPU" value={online ? percent(app.cpuPercent) : "–"}><Plot points={usage.cpu} span={span} max={usage.cpuMax} /></Stat>
      <Stat label="Memória" value={online ? megabytes(app.memoryBytes) : "–"}><Plot points={usage.memory} span={span} max={usage.memoryMax} /></Stat>
      <Stat label="No ar há" value={online && app.startedAt ? duration(machine.now - app.startedAt) : "–"} />
      <Stat label="Problemas em aberto" value={count(problems)} bad={problems > 0} href={appPath(machine.id, app.key, "issues")} />
      <Stat label="Reinícios" value={app.off ? "–" : count(app.restarts)} href={appPath(machine.id, app.key, "events")} />
    </div>
  );
}

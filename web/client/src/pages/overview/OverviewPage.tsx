import type { ReactNode } from "react";
import type { AppHours } from "@web/api.ts";
import { ErrorBars } from "@/charts/ErrorBars.tsx";
import { countErrors, lastHours, sumErrors } from "@/charts/hours.ts";
import { EventTable } from "@/components/EventTable.tsx";
import { PageHead } from "@/components/PageHead.tsx";
import { Panel, Waiting } from "@/components/Panel.tsx";
import { Stat } from "@/components/Stat.tsx";
import { count } from "@/lib/format.ts";
import { serverPath } from "@/lib/route.ts";
import { placedApps } from "@/lib/target.ts";
import { useApi } from "@/lib/useApi.ts";
import { usePanel } from "@/live/PanelContext.ts";
import { ServerMeters, ServerStatus } from "@/pages/servers/ServerStatus.tsx";
import { Attention, findAttention } from "./Attention.tsx";

const RECENT_EVENTS = 6;

/** Se está tudo bem, em uma olhada; se não está, o que ver primeiro. */
export function OverviewPage(): ReactNode {
  const { machines, issues, issuesVersion } = usePanel();
  const { data, problem } = useApi<AppHours[]>("/api/hours?days=1", issuesVersion);
  const apps = placedApps(machines);
  const running = apps.filter(({ app }) => app.status === "online").length;
  const online = machines.filter((m) => m.online).length;
  const hours = sumErrors((data ?? []).map((a) => a.hours));
  const attention = findAttention(machines, issues);
  return (
    <>
      <PageHead title="Visão geral" note={attention.length ? "Algo precisa da sua atenção" : "Tudo funcionando"} />
      <div className="stats">
        <Stat label="Apps rodando" value={count(running)} note={`de ${count(apps.length)}`} href="#/apps" />
        <Stat label="Servidores conectados" value={count(online)} note={`de ${count(machines.length)}`} bad={online < machines.length} href="#/servers" />
        <Stat label="Problemas em aberto" value={count(issues.length)} bad={issues.length > 0} href="#/issues" />
        <Stat label="Erros em 24 horas" value={data ? count(countErrors(lastHours(hours))) : "–"} href="#/issues" />
      </div>
      <div className="overview-grid">
        <div>
          <Panel title="Precisa de atenção" flush><Attention items={attention} /></Panel>
          <Panel title="Atividade recente" tools={<a href="#/events">Ver todos</a>}><EventTable limit={RECENT_EVENTS} /></Panel>
        </div>
        <div>
          <Panel title="Erros por hora">{data ? <ErrorBars points={hours} axis /> : <Waiting problem={problem} />}</Panel>
          <Panel title="Servidores" tools={<a href="#/servers">Ver todos</a>} flush>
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
      </div>
    </>
  );
}

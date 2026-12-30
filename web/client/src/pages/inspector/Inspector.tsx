import { useEffect, type ReactNode } from "react";
import type { LogTarget } from "@web/api.ts";
import { insideUsage, liveSpan, liveUsage } from "@/charts/live.ts";
import { Plot, type Point } from "@/charts/Plot.tsx";
import { AppActions } from "@/components/AppActions.tsx";
import { AppCommands } from "@/components/AppCommands.tsx";
import { AppFacts } from "@/components/AppFacts.tsx";
import { AppSettingsForm } from "@/components/AppSettingsForm.tsx";
import { EventTable } from "@/components/EventTable.tsx";
import { Icon } from "@/components/Icon.tsx";
import { Menu } from "@/components/Menu.tsx";
import { MetricGrid } from "@/components/MetricGrid.tsx";
import { nodeMetrics, ownMetrics, shortMs } from "@/lib/metrics.ts";
import { ProcessList } from "@/components/ProcessList.tsx";
import { Status } from "@/components/Status.tsx";
import { canDo } from "@/lib/access.ts";
import { count, megabytes, percent, splitKey } from "@/lib/format.ts";
import { appPath } from "@/lib/route.ts";
import { targetId, type PlacedApp } from "@/lib/target.ts";
import { usePanel, type InspectorTab } from "@/live/PanelContext.ts";
import { useAppControls } from "@/live/useAppControls.ts";
import type { LogEntry } from "@/live/useLive.ts";
import { OffNotice } from "@/components/OffNotice.tsx";
import { LogPane } from "@/pages/logs/LogPane.tsx";

const TABS: Record<InspectorTab, string> = { summary: "Resumo", logs: "Logs", processes: "Processos", settings: "Configurar" };
const RECENT_EVENTS = 5;

/** Um app ao lado da lista, para olhar e agir sem perder o lugar. */
export function Inspector({ target, tab, log, onClose }: { target: LogTarget; tab: InspectorTab; log: LogEntry[]; onClose: () => void }): ReactNode {
  const { machines, busy, inspect } = usePanel();
  const { menu } = useAppControls();
  const machine = machines.find((m) => m.id === target.machineId);
  const app = machine?.apps.find((a) => a.key === target.key);
  const { project, name } = splitKey(target.key);

  useEffect(() => {
    // Com uma janela ou um menu aberto, o Esc é deles.
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !e.defaultPrevented && !document.querySelector("dialog[open], .menu-list") && onClose();
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  });

  return (
    <aside className="inspector" aria-label={`Detalhes de ${name}`}>
      <header>
        <div>
          <h2>{name}</h2>
          <p className="muted">{project}{machine && `, em ${machine.name}`}</p>
        </div>
        {app && <Status app={app} busy={busy.get(targetId(target))} />}
        <a className="icon-button" href={appPath(target.machineId, target.key)} title="Abrir a página do app" aria-label="Abrir a página do app"><Icon name="expand" /></a>
        <button type="button" className="icon-button" aria-label="Fechar detalhes" title="Fechar (Esc)" onClick={onClose}><Icon name="close" /></button>
      </header>
      {machine && app ? (
        <>
          <div className="inspector-actions"><AppActions machine={machine} app={app} /><Menu label="Mais ações" items={menu({ machine, app })} /></div>
          <nav className="tabs" aria-label="Partes do app">
            {(Object.keys(TABS) as InspectorTab[]).filter((id) => id !== "settings" || canDo(machine, "manage", app.key)).map((id) => <button key={id} type="button" aria-pressed={tab === id} onClick={() => inspect(target, id)}>{TABS[id]}</button>)}
          </nav>
          {app.off && <OffNotice machines={[machine]} />}
          <div className="inspector-body" data-tab={tab}>
            {tab === "summary" && <Summary machine={machine} app={app} />}
            {tab === "logs" && <LogPane key={targetId(target)} log={log} target={target} online={!app.off} />}
            {tab === "processes" && <ProcessList machine={machine} app={app} />}
            {tab === "settings" && <AppSettingsForm key={targetId(target)} machine={machine} app={app} />}
          </div>
        </>
      ) : <p className="empty">O app não está disponível agora.</p>}
    </aside>
  );
}

function Summary({ machine, app }: PlacedApp): ReactNode {
  const online = app.status === "online";
  const usage = liveUsage({ machine, app });
  const inside = online ? app.inside : undefined;
  const more = inside && insideUsage(inside);
  const own = inside ? ownMetrics(inside) : [];
  const span = liveSpan(machine);
  const mini = (label: string, value: string, points: Point[], max: number, note?: string) => (
    <div className="mini"><span className="muted">{label}</span><Plot points={points} span={span} max={max} /><strong>{value}{note && <small>{note}</small>}</strong></div>
  );
  return (
    <>
      {app.error && <p className="problem">{app.error}</p>}
      {online && (
        <div className="minis">
          {mini("CPU", percent(app.cpuPercent), usage.cpu, usage.cpuMax)}
          {mini("Memória", megabytes(app.memoryBytes), usage.memory, usage.memoryMax, app.maxMemoryBytes ? `de ${megabytes(app.maxMemoryBytes)}` : undefined)}
          {inside && more && mini("Event loop", shortMs(inside.loopDelayMs), more.loop, more.loopMax)}
          {inside?.http && more && mini("Pedidos por minuto", count(inside.http.perMinute), more.requests, more.requestsMax, inside.http.failuresPerMinute ? `${count(inside.http.failuresPerMinute)} com falha` : undefined)}
        </div>
      )}
      {inside && inside.actions.length > 0 && <section><h3>Ações do app</h3><AppCommands machine={machine} app={app} /></section>}
      {inside && <section><h3>Por dentro</h3><MetricGrid items={[...own, ...nodeMetrics(inside)]} /></section>}
      <section><h3>Detalhes</h3><AppFacts app={app} /></section>
      <section><h3>Últimos eventos</h3><EventTable target={{ machineId: machine.id, key: app.key }} limit={RECENT_EVENTS} /></section>
    </>
  );
}

import { useState, type ReactNode } from "react";
import type { LinkApp } from "../../../src/shared/link.ts";
import type { AppHours, History, HistoryRange, IssueInfo, MachineInfo } from "../../shared/api.ts";
import { useApi } from "./api.ts";
import { Chart, type Span } from "./Chart.tsx";
import { clock, dateTime, megabytes, percent } from "./format.ts";
import { ErrorBars, HourLegend, HourMap } from "./Hours.tsx";
import { appPath } from "./route.ts";
import { AppRow, Facts, LIVE_GAP_MS, LIVE_MS, MIN_CPU_SCALE, Tiles } from "./ServersPage.tsx";
import type { Act } from "./Status.tsx";
import { Table } from "./Table.tsx";

type Range = "live" | HistoryRange;
const RANGES: Record<Range, { label: string; start: string }> = {
  live: { label: "Ao vivo", start: "5 min atrás" },
  "1h": { label: "1 hora", start: "1 hora atrás" },
  "24h": { label: "24 horas", start: "24 horas atrás" },
  "7d": { label: "7 dias", start: "7 dias atrás" },
  "30d": { label: "30 dias", start: "30 dias atrás" },
};
const WEEK_HOURS = 7 * 24;

interface Props {
  machines: MachineInfo[];
  machine: MachineInfo;
  app: LinkApp;
  issues: IssueInfo[];
  issuesVersion: number;
  busy: ReadonlyMap<string, string>;
  onAct: Act;
}

export function AppDashboard({ machines, machine, app, issues, issuesVersion, busy, onAct }: Props): ReactNode {
  const [range, setRange] = useState<Range>("live");
  const target = new URLSearchParams({ machineId: machine.id, key: app.key });
  const week = useApi<AppHours[]>(`/api/hours?days=7&${target}`, issuesVersion).data?.[0]?.hours ?? [];
  const history = useApi<History>(range === "live" ? undefined : `/api/machines/${machine.id}/history?${new URLSearchParams({ key: app.key, range })}`);
  const problems = issues.filter((i) => i.machineId === machine.id && i.key === app.key).length;
  const elsewhere = machines.flatMap((m) => (m.id === machine.id ? [] : m.apps.filter((a) => a.key === app.key).map((a) => ({ machine: m, app: a }))));
  return (
    <>
      {app.error && <p className="problem">{app.error}</p>}
      <section className="panel"><Tiles app={app} machine={machine} problems={problems} /></section>
      <section className="panel">
        <header className="panel-head"><h2>Últimos 7 dias, hora a hora</h2><HourLegend /></header>
        <HourMap points={week} hours={WEEK_HOURS} />
      </section>
      <section className="panel">
        <header className="panel-head">
          <h2>Consumo</h2>
          <div className="ranges" role="group" aria-label="Período">
            {(Object.keys(RANGES) as Range[]).map((id) => <button key={id} type="button" aria-pressed={range === id} onClick={() => setRange(id)}>{RANGES[id].label}</button>)}
          </div>
        </header>
        {range === "live" ? <LiveCharts app={app} machine={machine} /> : history.data ? <HistoryCharts app={app} history={history.data} range={range} /> : <p className="muted chart-wait">{history.problem ?? "Carregando…"}</p>}
      </section>
      <div className="two">
        <section className="panel">
          <header className="panel-head"><h2>Erros nas últimas 24 horas</h2><a href={appPath(machine.id, app.key, "issues")}>Ver problemas</a></header>
          <ErrorBars points={week} />
        </section>
        <section className="panel">
          <header className="panel-head"><h2>Processos</h2></header>
          <Table titles={["PID", "Nome", "Memória"]} empty="Nenhum. O app não está rodando." rows={app.processes.map((p) => [p.pid, p.name, megabytes(p.memoryBytes)])} />
        </section>
      </div>
      <section className="panel"><header className="panel-head"><h2>Detalhes</h2></header><Facts app={app} /></section>
      {elsewhere.length > 0 && (
        <section>
          <h2 className="section-title">Em outros servidores</h2>
          {elsewhere.map((other) => (
            <div key={other.machine.id}><p className="muted">{other.machine.name}</p><AppRow {...other} issues={issues} busy={busy} onAct={onAct} /></div>
          ))}
        </section>
      )}
    </>
  );
}

function LiveCharts({ app, machine }: { app: LinkApp; machine: MachineInfo }): ReactNode {
  if (app.status !== "online") return <p className="muted chart-wait">O app não está rodando.</p>;
  const span: Span = { from: machine.now - LIVE_MS, to: machine.now, gapMs: LIVE_GAP_MS };
  const events = machine.events.filter((e) => e.app === app.key);
  const cpuPeak = Math.max(app.cpuPercent, ...app.samples.map((s) => s.cpuPercent));
  const limit = app.maxMemoryBytes;
  const common = { span, events, formatTime: clock, startLabel: RANGES.live.start };
  return (
    <div className="two">
      <Chart {...common} title="CPU" current={percent(app.cpuPercent)} note={`pico ${percent(cpuPeak)}`} max={Math.max(MIN_CPU_SCALE, cpuPeak)} format={percent}
        points={app.samples.map((s) => ({ at: s.at, value: s.cpuPercent }))} />
      <Chart {...common} title="Memória" current={megabytes(app.memoryBytes)} note={limit ? `limite ${megabytes(limit)}` : `pico ${megabytes(app.peakMemoryBytes)}`}
        max={Math.max(limit ?? 0, app.peakMemoryBytes) * 1.1} limit={limit} format={megabytes} points={app.samples.map((s) => ({ at: s.at, value: s.memoryBytes }))} />
    </div>
  );
}

function HistoryCharts({ app, history, range }: { app: LinkApp; history: History; range: HistoryRange }): ReactNode {
  const { points } = history;
  if (!points.length) return <p className="muted chart-wait">Ainda não há medições desse período. Elas são gravadas a cada minuto com o servidor conectado.</p>;
  const span: Span = { from: history.from, to: history.to, gapMs: history.stepMs * 2.5 };
  const cpuPeak = Math.max(...points.map((p) => p.cpuMax));
  const memoryPeak = Math.max(...points.map((p) => p.memoryMax));
  const average = points.reduce((sum, p) => sum + p.cpuAverage, 0) / points.length;
  const limit = app.maxMemoryBytes;
  const common = { span, events: history.events, formatTime: dateTime, startLabel: RANGES[range].start };
  return (
    <div className="two">
      <Chart {...common} title="CPU média" current={percent(average)} note={`pico ${percent(cpuPeak)}`} max={Math.max(MIN_CPU_SCALE, ...points.map((p) => p.cpuAverage))} format={percent}
        points={points.map((p) => ({ at: p.at, value: p.cpuAverage }))} />
      <Chart {...common} title="Memória máxima" current={megabytes(memoryPeak)} note={limit ? `limite ${megabytes(limit)}` : ""} max={Math.max(limit ?? 0, memoryPeak) * 1.1} limit={limit} format={megabytes}
        points={points.map((p) => ({ at: p.at, value: p.memoryMax }))} />
    </div>
  );
}

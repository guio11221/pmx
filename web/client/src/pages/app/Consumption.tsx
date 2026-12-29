import { useState, type ReactNode } from "react";
import type { LinkApp } from "@pmx/link.ts";
import type { History, HistoryPoint, HistoryRange } from "@web/api.ts";
import { Chart } from "@/charts/Chart.tsx";
import { insideUsage, liveSpan, liveUsage, MIN_CPU_SCALE } from "@/charts/live.ts";
import type { Span } from "@/charts/Plot.tsx";
import { shortMs } from "@/components/MetricGrid.tsx";
import { Panel } from "@/components/Panel.tsx";
import { Segmented } from "@/components/Segmented.tsx";
import { clock, count, dateTime, megabytes, percent } from "@/lib/format.ts";
import type { PlacedApp } from "@/lib/target.ts";
import { useApi } from "@/lib/useApi.ts";

type Range = "live" | HistoryRange;
const RANGES: Record<Range, string> = { live: "Ao vivo", "1h": "1 hora", "24h": "24 horas", "7d": "7 dias", "30d": "30 dias" };
const STARTS: Record<Range, string> = { live: "5 min atrás", "1h": "1 hora atrás", "24h": "24 horas atrás", "7d": "7 dias atrás", "30d": "30 dias atrás" };

/** CPU e memória, ao vivo ou do que ficou gravado. */
export function Consumption({ machine, app }: PlacedApp): ReactNode {
  const [range, setRange] = useState<Range>("live");
  const history = useApi<History>(range === "live" ? undefined : `/api/machines/${machine.id}/history?${new URLSearchParams({ key: app.key, range })}`);
  return (
    <Panel title="Consumo" tools={<Segmented label="Período" options={RANGES} value={range} onChange={setRange} />}>
      {range === "live" ? <LiveCharts app={app} machine={machine} />
        : history.data ? <HistoryCharts app={app} history={history.data} range={range} />
        : <p className="empty chart-wait">{history.problem ?? "Carregando…"}</p>}
    </Panel>
  );
}

function LiveCharts({ app, machine }: PlacedApp): ReactNode {
  if (app.status !== "online") return <p className="empty chart-wait">O app não está rodando.</p>;
  const usage = liveUsage({ machine, app });
  const { inside } = app;
  const more = inside && insideUsage(inside);
  const events = machine.events.filter((e) => e.app === app.key);
  const cpuPeak = Math.max(app.cpuPercent, ...app.samples.map((s) => s.cpuPercent));
  const limit = app.maxMemoryBytes;
  const releases = machine.releases.filter((r) => r.apps.includes(app.key));
  const common = { span: liveSpan(machine), events, releases, formatTime: clock, startLabel: STARTS.live };
  return (
    <div className="two">
      <Chart {...common} title="CPU" current={percent(app.cpuPercent)} note={`pico ${percent(cpuPeak)}`} max={usage.cpuMax} format={percent} points={usage.cpu} />
      <Chart {...common} title="Memória" current={megabytes(app.memoryBytes)} note={limit ? `limite ${megabytes(limit)}` : `pico ${megabytes(app.peakMemoryBytes)}`}
        max={usage.memoryMax} limit={limit} format={megabytes} points={usage.memory} />
      {inside && more && <Chart {...common} title="Heap" current={megabytes(inside.heapUsedBytes)} note={`de ${megabytes(inside.heapTotalBytes)} reservados`} max={more.heapMax} format={megabytes} points={more.heap} />}
      {inside && more && <Chart {...common} title="Atraso do event loop" current={shortMs(inside.loopDelayMs)} note={`p95 ${shortMs(inside.loopDelayP95Ms)}`} max={more.loopMax} format={shortMs} points={more.loop} />}
      {inside?.http && more && <Chart {...common} title="Pedidos por minuto" current={count(inside.http.perMinute)} note={`${count(inside.http.failuresPerMinute)} com falha`} max={more.requestsMax} format={(n) => count(Math.round(n))} points={more.requests} />}
      {inside?.http && more && <Chart {...common} title="Tempo de resposta p95" current={inside.http.p95Ms === undefined ? "–" : shortMs(inside.http.p95Ms)} note={inside.http.p50Ms === undefined ? "" : `típico ${shortMs(inside.http.p50Ms)}`} max={more.p95Max} format={shortMs} points={more.p95} />}
    </div>
  );
}

function HistoryCharts({ app, history, range }: { app: LinkApp; history: History; range: HistoryRange }): ReactNode {
  const { points } = history;
  if (!points.length) return <p className="empty chart-wait">Ainda não há medições desse período. Elas são gravadas a cada minuto com o servidor conectado.</p>;
  const span: Span = { from: history.from, to: history.to, gapMs: history.stepMs * 2.5 };
  const cpuPeak = Math.max(...points.map((p) => p.cpuMax));
  const memoryPeak = Math.max(...points.map((p) => p.memoryMax));
  const average = points.reduce((sum, p) => sum + p.cpuAverage, 0) / points.length;
  const limit = app.maxMemoryBytes;
  const common = { span, events: history.events, releases: history.releases, formatTime: dateTime, startLabel: STARTS[range] };
  /** Só aparece se o app mandou essa medida no período. */
  const extra = (title: string, read: (p: HistoryPoint) => number | undefined, format: (n: number) => string, min: number) => {
    const own = points.flatMap((p) => { const value = read(p); return value === undefined ? [] : [{ at: p.at, value }]; });
    if (!own.length) return null;
    const peak = Math.max(...own.map((p) => p.value));
    return <Chart {...common} title={title} current={format(own.at(-1)!.value)} note={`pico ${format(peak)}`} max={Math.max(min, peak) * 1.1} format={format} points={own} />;
  };
  return (
    <div className="two">
      <Chart {...common} title="CPU média" current={percent(average)} note={`pico ${percent(cpuPeak)}`} max={Math.max(MIN_CPU_SCALE, ...points.map((p) => p.cpuAverage))} format={percent}
        points={points.map((p) => ({ at: p.at, value: p.cpuAverage }))} />
      <Chart {...common} title="Memória máxima" current={megabytes(memoryPeak)} note={limit ? `limite ${megabytes(limit)}` : ""} max={Math.max(limit ?? 0, memoryPeak) * 1.1} limit={limit} format={megabytes}
        points={points.map((p) => ({ at: p.at, value: p.memoryMax }))} />
      {extra("Heap máximo", (p) => p.heapMax, megabytes, 0)}
      {extra("Atraso máximo do event loop", (p) => p.loopDelayMax, shortMs, 50)}
      {extra("Pedidos por minuto", (p) => p.perMinute, (n) => count(Math.round(n)), 10)}
      {extra("Pior tempo de resposta p95", (p) => p.p95Max, shortMs, 100)}
    </div>
  );
}

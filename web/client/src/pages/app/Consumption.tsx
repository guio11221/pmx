import { useState, type ReactNode } from "react";
import type { LinkApp } from "@pmx/link.ts";
import type { History, HistoryRange } from "@web/api.ts";
import { Chart } from "@/charts/Chart.tsx";
import { liveSpan, liveUsage, MIN_CPU_SCALE } from "@/charts/live.ts";
import type { Span } from "@/charts/Plot.tsx";
import { Panel } from "@/components/Panel.tsx";
import { Segmented } from "@/components/Segmented.tsx";
import { clock, dateTime, megabytes, percent } from "@/lib/format.ts";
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
  const events = machine.events.filter((e) => e.app === app.key);
  const cpuPeak = Math.max(app.cpuPercent, ...app.samples.map((s) => s.cpuPercent));
  const limit = app.maxMemoryBytes;
  const common = { span: liveSpan(machine), events, formatTime: clock, startLabel: STARTS.live };
  return (
    <div className="two">
      <Chart {...common} title="CPU" current={percent(app.cpuPercent)} note={`pico ${percent(cpuPeak)}`} max={usage.cpuMax} format={percent} points={usage.cpu} />
      <Chart {...common} title="Memória" current={megabytes(app.memoryBytes)} note={limit ? `limite ${megabytes(limit)}` : `pico ${megabytes(app.peakMemoryBytes)}`}
        max={usage.memoryMax} limit={limit} format={megabytes} points={usage.memory} />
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
  const common = { span, events: history.events, formatTime: dateTime, startLabel: STARTS[range] };
  return (
    <div className="two">
      <Chart {...common} title="CPU média" current={percent(average)} note={`pico ${percent(cpuPeak)}`} max={Math.max(MIN_CPU_SCALE, ...points.map((p) => p.cpuAverage))} format={percent}
        points={points.map((p) => ({ at: p.at, value: p.cpuAverage }))} />
      <Chart {...common} title="Memória máxima" current={megabytes(memoryPeak)} note={limit ? `limite ${megabytes(limit)}` : ""} max={Math.max(limit ?? 0, memoryPeak) * 1.1} limit={limit} format={megabytes}
        points={points.map((p) => ({ at: p.at, value: p.memoryMax }))} />
    </div>
  );
}

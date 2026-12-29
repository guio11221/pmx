import { useState, type ReactNode } from "react";
import type { HistoryRange, MachineHistory, MachineHistoryPoint } from "@web/api.ts";
import { Chart } from "@/charts/Chart.tsx";
import { MIN_CPU_SCALE } from "@/charts/live.ts";
import { Icon } from "@/components/Icon.tsx";
import { PageHead } from "@/components/PageHead.tsx";
import { Empty, Panel } from "@/components/Panel.tsx";
import { Segmented } from "@/components/Segmented.tsx";
import { Status } from "@/components/Status.tsx";
import { Table } from "@/components/Table.tsx";
import { dateTime, gigabytes, megabytes, percent, shortKey } from "@/lib/format.ts";
import { appPath } from "@/lib/route.ts";
import { useApi } from "@/lib/useApi.ts";
import { usePanel } from "@/live/PanelContext.ts";
import { ServerMeters, ServerStatus, specsOf } from "./ServerStatus.tsx";

const RANGES: Record<HistoryRange, string> = { "1h": "1 hora", "24h": "24 horas", "7d": "7 dias", "30d": "30 dias" };

/** Um computador: o consumo de agora, o histórico e os apps que estão nele. */
export function ServerPage({ id }: { id: string }): ReactNode {
  const { machines, openTerminal } = usePanel();
  const machine = machines.find((m) => m.id === id);
  const [range, setRange] = useState<HistoryRange>("24h");
  const { data, problem } = useApi<MachineHistory>(`/api/machines/${id}/usage?range=${range}`);
  if (!machine) return <Panel><Empty>Este servidor não está mais no painel. <a href="#/servers">Ver servidores</a></Empty></Panel>;
  const online = machine.apps.filter((app) => app.status === "online");
  const heaviest = machine.apps.toSorted((a, b) => b.memoryBytes - a.memoryBytes);
  return (
    <>
      <PageHead trail={[{ label: "Processos", href: "#/servers" }]} title={machine.name} state={<ServerStatus machine={machine} />} note={specsOf(machine)}>
        {machine.terminal?.enabled && <button type="button" onClick={() => openTerminal(id)}><Icon name="terminal" />Abrir terminal</button>}
      </PageHead>
      {machine.system && <Panel><ServerMeters machine={machine} allDisks /></Panel>}
      <Panel title="Histórico" tools={<Segmented label="Período" options={RANGES} value={range} onChange={setRange} />}>
        {!data ? <p className="empty chart-wait">{problem ?? "Carregando…"}</p>
          : data.points.length ? <Charts history={data} start={`${RANGES[range]} atrás`} />
          : <p className="empty chart-wait">Ainda não há medições desse período. Elas são gravadas a cada minuto com o servidor conectado.</p>}
      </Panel>
      <Panel title="Apps neste servidor" tools={<span className="muted">{online.length} de {machine.apps.length} rodando</span>} flush>
        <Table titles={["App", "Situação", "CPU", "Memória"]} empty="Nenhum app para mostrar agora." rows={heaviest.map((app) => [
          <a href={appPath(id, app.key)}>{shortKey(app.key)}</a>, <Status app={app} />, app.status === "online" ? percent(app.cpuPercent) : "–", app.status === "online" ? megabytes(app.memoryBytes) : "–",
        ])} />
      </Panel>
    </>
  );
}

function Charts({ history, start }: { history: MachineHistory; start: string }): ReactNode {
  const { points, from, to, stepMs } = history;
  const common = { span: { from, to, gapMs: stepMs * 2.5 }, events: [], formatTime: dateTime, startLabel: start };
  const top = (read: (p: MachineHistoryPoint) => number) => Math.max(...points.map(read));
  const average = points.reduce((sum, p) => sum + p.cpuAverage, 0) / points.length;
  const disk = points.flatMap(({ at, diskMax }) => (diskMax === undefined ? [] : [{ at, value: diskMax }]));
  const total = top((p) => p.memoryTotal);
  return (
    <div className="side-by-side">
      <Chart {...common} title="CPU média" current={percent(average)} note={`pico ${percent(top((p) => p.cpuMax))}`} max={Math.max(MIN_CPU_SCALE, top((p) => p.cpuAverage)) * 1.1} format={percent}
        points={points.map((p) => ({ at: p.at, value: p.cpuAverage }))} />
      <Chart {...common} title="Memória máxima" current={gigabytes(top((p) => p.memoryMax))} note={`de ${gigabytes(total)}`} max={total} exact format={gigabytes}
        points={points.map((p) => ({ at: p.at, value: p.memoryMax }))} />
      {disk.length > 0 && <Chart {...common} title="Disco mais cheio" current={percent(disk.at(-1)!.value)} note="em uso" max={100} exact format={percent} points={disk} />}
    </div>
  );
}

import { useState, type ReactNode } from "react";
import type { AppHours, AppUptime } from "@web/api.ts";
import { Chart } from "@/charts/Chart.tsx";
import { ErrorBars } from "@/charts/ErrorBars.tsx";
import { countErrors, daySpan, hourLabel, lastHours, sumErrors, sumHours } from "@/charts/hours.ts";
import { liveTotals, MIN_CPU_SCALE, TOTALS_SPAN } from "@/charts/live.ts";
import { Panel } from "@/components/Panel.tsx";
import { Segmented } from "@/components/Segmented.tsx";
import { Stat } from "@/components/Stat.tsx";
import { statusOf, type Kind } from "@/lib/appStatus.ts";
import { count, duration, gigabytes, megabytes, percent } from "@/lib/format.ts";
import { shareOf, uptimeText } from "@/lib/uptime.ts";
import { useApi } from "@/lib/useApi.ts";
import { usePanel } from "@/live/PanelContext.ts";
import { Attention, type AttentionItem } from "@/pages/overview/Attention.tsx";
import type { Row } from "./processes.ts";

const RANGES = { live: "Ao vivo", day: "24 horas" };
const KINDS: Array<{ kind: Kind; label: string }> = [
  { kind: "ok", label: "rodando" }, { kind: "wait", label: "iniciando" }, { kind: "bad", label: "com problema" }, { kind: "off", label: "parados" },
];
const MAX_ATTENTION = 4;
/** Abaixo disso, em GB as mudanças sumiriam no arredondamento. */
const MIN_GIGABYTES = 10 * 1024 ** 3;

/** A situação geral, antes da tabela: os números, o consumo e o que precisa de atenção. */
export function Summary({ rows, attention }: { rows: Row[]; attention: AttentionItem[] }): ReactNode {
  const { issuesVersion } = usePanel();
  const { data: hours } = useApi<AppHours[]>("/api/hours?days=1", issuesVersion);
  const { data: uptime } = useApi<AppUptime[]>("/api/uptime?days=1");
  const running = rows.filter(({ app }) => app.status === "online");
  const http = running.flatMap(({ app }) => app.inside?.http ?? []);
  const errors = hours && sumErrors(hours.map((a) => a.hours));
  const failures = http.reduce((sum, h) => sum + h.failuresPerMinute, 0);
  return (
    <section className="summary" aria-label="Resumo">
      <div className="stats">
        <Stat icon="apps" label="Apps rodando" value={count(running.length)} note={`de ${count(rows.length)}`}><StatusBar rows={rows} /></Stat>
        <Stat icon="check" label="Disponibilidade em 24 horas" value={uptime ? uptimeText(shareOf(uptime.flatMap((a) => a.hours))) : "–"}><p className="stat-foot">Tempo no ar, somando todos os apps</p></Stat>
        <Stat icon="issues" label="Erros em 24 horas" value={errors ? count(countErrors(lastHours(errors))) : "–"} href="#/issues">{errors && <ErrorBars points={errors} />}</Stat>
        {http.length > 0 && (
          <Stat icon="events" label="Pedidos por minuto" value={count(http.reduce((sum, h) => sum + h.perMinute, 0))}><p className={failures ? "stat-foot bad" : "stat-foot"}>{failures ? `${count(failures)} com falha` : "Nenhum com falha"}</p></Stat>
        )}
      </div>
      <div className="summary-grid">
        <Usage hours={hours} />
        <Panel title="Precisa de atenção" tools={attention.length > MAX_ATTENTION && <a href="#/overview">Ver todos ({count(attention.length)})</a>} flush><Attention items={attention.slice(0, MAX_ATTENTION)} /></Panel>
      </div>
    </section>
  );
}

/** Quantos apps há em cada situação. */
function StatusBar({ rows }: { rows: Row[] }): ReactNode {
  const kinds = rows.map(({ app }) => statusOf(app).kind);
  const parts = KINDS.map((part) => ({ ...part, amount: kinds.filter((kind) => kind === part.kind).length })).filter(({ amount }) => amount > 0);
  return (
    <>
      <div className="status-bar" aria-hidden="true">{parts.map(({ kind, amount }) => <i key={kind} data-kind={kind} style={{ flexGrow: amount }} />)}</div>
      <p className="stat-foot">{parts.map(({ label, amount }) => `${count(amount)} ${label}`).join(" · ")}</p>
    </>
  );
}

/** O consumo de todos os apps juntos. */
function Usage({ hours }: { hours?: AppHours[] }): ReactNode {
  const { machines } = usePanel();
  const [range, setRange] = useState<keyof typeof RANGES>("live");
  const live = range === "live";
  // A CPU de cada servidor vai até 100%, então a de vários é a média deles.
  const online = machines.filter((m) => m.online);
  const lists = (hours ?? []).map((a) => a.hours);
  const machinesWithHours = Math.max(1, new Set(hours?.filter((a) => a.hours.length).map((a) => a.machineId)).size);
  const { cpu, memory } = live ? liveTotals(online) : {
    cpu: sumHours(lists, (h) => h.cpu).map((p) => ({ ...p, value: p.value / machinesWithHours })),
    memory: sumHours(lists, (h) => h.memory),
  };
  const common = {
    span: live ? TOTALS_SPAN : daySpan(), events: [], startLabel: live ? "5 min atrás" : "24 horas atrás",
    formatTime: live ? (at: number) => (at ? `há ${duration(-at)}` : "agora") : hourLabel,
  };
  const chart = (title: string, points: typeof cpu, min: number, format: (value: number) => string) => {
    const peak = Math.max(...points.map((p) => p.value));
    return <Chart {...common} title={title} current={format(points.at(-1)!.value)} note={`pico ${format(peak)}`} points={points} max={Math.max(min, peak) * 1.1} format={format} />;
  };
  return (
    <Panel title="Consumo dos apps" tools={<Segmented label="Período" options={RANGES} value={range} onChange={setRange} />}>
      {cpu.length && memory.length
        ? <div className="two">{chart(online.length > 1 ? "CPU, média dos servidores" : "CPU", cpu, MIN_CPU_SCALE, percent)}{chart("Memória", memory, 0, Math.max(...memory.map((p) => p.value)) < MIN_GIGABYTES ? megabytes : gigabytes)}</div>
        : <p className="empty chart-wait">{live ? "Nenhum app rodando agora." : hours ? "Ainda não há medições. Elas são gravadas a cada minuto." : "Carregando…"}</p>}
    </Panel>
  );
}

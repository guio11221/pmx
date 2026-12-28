import { useState, type ReactNode } from "react";
import type { AppHours, HourPoint, MachineInfo } from "../../shared/api.ts";
import { useApi } from "./api.ts";
import { Plot } from "./Chart.tsx";
import { megabytes, percent } from "./format.ts";
import { ErrorBars, HOUR_MS, HourLegend, HourMap } from "./Hours.tsx";
import { appPath } from "./route.ts";
import { MIN_CPU_SCALE } from "./ServersPage.tsx";
import { Status } from "./Status.tsx";
import { targetId } from "./useLive.ts";

/** Todos os apps, de todos os servidores, no último dia. */
export function AppsPage({ machines, busy, issuesVersion }: { machines: MachineInfo[]; busy: ReadonlyMap<string, string>; issuesVersion: number }): ReactNode {
  const [filter, setFilter] = useState("");
  const { data, problem } = useApi<AppHours[]>("/api/hours?days=1", issuesVersion);
  const hoursOf = new Map(data?.map((a) => [targetId(a), a.hours]));
  const wanted = filter.trim().toLowerCase();
  const apps = machines.flatMap((machine) => machine.apps.map((app) => ({ machine, app }))).filter(({ machine, app }) => `${app.key} ${machine.name}`.toLowerCase().includes(wanted));
  return (
    <>
      <header className="page-head">
        <h1>Apps</h1>
        <HourLegend />
        <input type="search" placeholder="Filtrar apps" aria-label="Filtrar apps" value={filter} onChange={(e) => setFilter(e.target.value)} />
      </header>
      {problem && <p className="problem">{problem}</p>}
      {!apps.length && <p className="panel muted">{wanted ? "Nenhum app com esse nome." : "Nenhum app conectado agora. Confira a tela Servidores."}</p>}
      {apps.map(({ machine, app }) => {
        const id = targetId({ machineId: machine.id, key: app.key });
        const hours = hoursOf.get(id) ?? [];
        return (
          <article key={id} className="app-day">
            <header>
              <h2><a href={appPath(machine.id, app.key)}>{app.key}</a></h2>
              <Status app={app} busy={busy.get(id)} />
              <span className="muted">{machine.name}</span>
            </header>
            <div className="panel day-grid">
              <section><h3>Últimas 24 horas</h3><HourMap points={hours} hours={24} /></section>
              <section><h3>Erros por hora</h3><ErrorBars points={hours} /></section>
              <section><h3>CPU média</h3><DayLine hours={hours} read={(h) => h.cpu} min={MIN_CPU_SCALE} format={percent} /></section>
              <section><h3>Memória</h3><DayLine hours={hours} read={(h) => h.memory} min={0} format={megabytes} /></section>
            </div>
          </article>
        );
      })}
    </>
  );
}

function DayLine({ hours, read, min, format }: { hours: HourPoint[]; read: (h: HourPoint) => number | undefined; min: number; format: (n: number) => string }): ReactNode {
  const points = hours.flatMap((h) => { const value = read(h); return value === undefined ? [] : [{ at: h.at, value }]; });
  if (!points.length) return <p className="muted">Sem medições ainda.</p>;
  const to = Math.floor(Date.now() / HOUR_MS) * HOUR_MS;
  const max = Math.max(...points.map((p) => p.value));
  return (
    <div className="day-line">
      <Plot points={points} span={{ from: to - 23 * HOUR_MS, to, gapMs: HOUR_MS * 1.5 }} max={Math.max(min, max) * 1.1} events={[]} />
      <span className="muted">máx. {format(max)}</span>
    </div>
  );
}

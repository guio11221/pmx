import { useState, type ReactNode } from "react";
import type { AppHours, HourPoint } from "@web/api.ts";
import { ErrorBars } from "@/charts/ErrorBars.tsx";
import { DayMap, HourLegend } from "@/charts/HourMap.tsx";
import { HOUR_MS } from "@/charts/hours.ts";
import { MIN_CPU_SCALE } from "@/charts/live.ts";
import { Plot } from "@/charts/Plot.tsx";
import { PageHead } from "@/components/PageHead.tsx";
import { Empty, Panel, Waiting } from "@/components/Panel.tsx";
import { Status } from "@/components/Status.tsx";
import { megabytes, percent } from "@/lib/format.ts";
import { appPath } from "@/lib/route.ts";
import { placedApps, targetId, targetOf } from "@/lib/target.ts";
import { useApi } from "@/lib/useApi.ts";
import { usePanel } from "@/live/PanelContext.ts";

/** Todos os apps, de todos os servidores, no último dia. */
export function AppsPage(): ReactNode {
  const { machines, busy, issuesVersion } = usePanel();
  const [filter, setFilter] = useState("");
  const { data, problem } = useApi<AppHours[]>("/api/hours?days=1", issuesVersion);
  const hoursOf = new Map(data?.map((a) => [targetId(a), a.hours]));
  const wanted = filter.trim().toLowerCase();
  const apps = placedApps(machines).filter(({ machine, app }) => `${app.key} ${machine.name}`.toLowerCase().includes(wanted));
  return (
    <>
      <PageHead icon="apps" title="Apps" note="As últimas 24 horas de cada um">
        <input type="search" placeholder="Filtrar apps" aria-label="Filtrar apps" value={filter} onChange={(e) => setFilter(e.target.value)} />
      </PageHead>
      {!apps.length && <Panel><Empty>{wanted ? "Nenhum app com esse nome." : "Nenhum app conectado agora. Confira a tela Servidores."}</Empty></Panel>}
      {apps.length > 0 && <HourLegend />}
      {apps.map(({ machine, app }) => {
        const id = targetId(targetOf({ machine, app }));
        const hours = hoursOf.get(id) ?? [];
        return (
          <article key={id} className="panel app-day">
            <header>
              <h2><a href={appPath(machine.id, app.key)}>{app.key}</a></h2>
              <Status app={app} busy={busy.get(id)} />
              <span className="muted">{machine.name}</span>
            </header>
            {!data ? <Waiting problem={problem} /> : (
              <div className="day-grid">
                <section><h3>Hora a hora</h3><DayMap points={hours} /></section>
                <section><h3>Erros por hora</h3><ErrorBars points={hours} /></section>
                <section><h3>CPU média</h3><DayLine hours={hours} read={(h) => h.cpu} min={MIN_CPU_SCALE} format={percent} /></section>
                <section><h3>Memória</h3><DayLine hours={hours} read={(h) => h.memory} min={0} format={megabytes} /></section>
              </div>
            )}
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
      <Plot points={points} span={{ from: to - 23 * HOUR_MS, to, gapMs: HOUR_MS * 1.5 }} max={Math.max(min, max) * 1.1} />
      <span className="muted">máx. {format(max)}</span>
    </div>
  );
}

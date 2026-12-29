import { useState, type ReactNode } from "react";
import type { AppHours, HourPoint } from "@web/api.ts";
import { ErrorBars } from "@/charts/ErrorBars.tsx";
import { DayMap, HourLegend } from "@/charts/HourMap.tsx";
import { countErrors, HOUR_MS, lastHours } from "@/charts/hours.ts";
import { MIN_CPU_SCALE } from "@/charts/live.ts";
import { Plot } from "@/charts/Plot.tsx";
import { PageHead } from "@/components/PageHead.tsx";
import { Empty, Panel } from "@/components/Panel.tsx";
import { Status } from "@/components/Status.tsx";
import { count, megabytes, percent, splitKey } from "@/lib/format.ts";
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
      <PageHead title="Apps" note={`${apps.length} de ${placedApps(machines).length}`}>
        <input type="search" placeholder="Filtrar apps" aria-label="Filtrar apps" value={filter} onChange={(e) => setFilter(e.target.value)} />
      </PageHead>
      {!apps.length ? <Empty>{wanted ? "Nenhum app com esse nome." : "Nenhum app conectado agora. Confira a tela Processos."}</Empty> : (
        <Panel title="Últimas 24 horas" tools={<HourLegend />} flush>
          <div className="table apps-table">
            <table>
              <thead><tr><th scope="col">App</th><th scope="col">Situação</th><th scope="col">Hora a hora</th><th scope="col">Erros</th><th scope="col">CPU média</th><th scope="col">Memória</th></tr></thead>
              <tbody>
                {apps.map(({ machine, app }) => {
                  const id = targetId(targetOf({ machine, app }));
                  const hours = hoursOf.get(id) ?? [];
                  const { project, name } = splitKey(app.key);
                  return (
                    <tr key={id}>
                      <th scope="row"><a href={appPath(machine.id, app.key)}>{name}</a><small>{[project !== name && project, machine.name].filter(Boolean).join(" · ")}</small></th>
                      <td><Status app={app} busy={busy.get(id)} /></td>
                      {!data ? <td colSpan={4}><span className="muted">{problem ?? "Carregando…"}</span></td> : (
                        <>
                          <td data-title="Hora a hora"><DayMap points={hours} /></td>
                          <td data-title="Erros"><DayErrors hours={hours} /></td>
                          <td data-title="CPU média"><DayLine hours={hours} read={(h) => h.cpu} min={MIN_CPU_SCALE} format={percent} /></td>
                          <td data-title="Memória"><DayLine hours={hours} read={(h) => h.memory} min={0} format={megabytes} /></td>
                        </>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Panel>
      )}
    </>
  );
}

function DayErrors({ hours }: { hours: HourPoint[] }): ReactNode {
  const total = countErrors(lastHours(hours));
  return <div className="day-line"><ErrorBars points={hours} /><span className={total ? "bad" : "muted"}>{count(total)}</span></div>;
}

function DayLine({ hours, read, min, format }: { hours: HourPoint[]; read: (h: HourPoint) => number | undefined; min: number; format: (n: number) => string }): ReactNode {
  const points = hours.flatMap((h) => { const value = read(h); return value === undefined ? [] : [{ at: h.at, value }]; });
  if (!points.length) return <span className="muted">Sem medições ainda</span>;
  const to = Math.floor(Date.now() / HOUR_MS) * HOUR_MS;
  const max = Math.max(...points.map((p) => p.value));
  return (
    <div className="day-line">
      <Plot points={points} span={{ from: to - 23 * HOUR_MS, to, gapMs: HOUR_MS * 1.5 }} max={Math.max(min, max) * 1.1} />
      <span title="O maior valor do dia">{format(max)}</span>
    </div>
  );
}

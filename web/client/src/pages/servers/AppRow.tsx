import { useState, type ReactNode } from "react";
import { liveSpan, liveUsage } from "@/charts/live.ts";
import { Plot } from "@/charts/Plot.tsx";
import { AppActions } from "@/components/AppActions.tsx";
import { AppFacts } from "@/components/AppFacts.tsx";
import { Icon } from "@/components/Icon.tsx";
import { Status } from "@/components/Status.tsx";
import { count, duration, megabytes, percent, splitKey } from "@/lib/format.ts";
import { appPath } from "@/lib/route.ts";
import { targetId, targetOf, type PlacedApp } from "@/lib/target.ts";
import { issuesOf, usePanel } from "@/live/PanelContext.ts";

/** Os títulos das colunas de `AppRow`. */
export function AppRowTitles(): ReactNode {
  return (
    <div className="row-line row-titles" aria-hidden="true">
      <span /><span>App</span><span>Situação</span><span>CPU</span><span>Memória</span><span>No ar há</span><span>Reinícios</span><span>Problemas</span><span />
    </div>
  );
}

/** Um app em uma linha, com os últimos cinco minutos. Aberta, mostra os detalhes. */
export function AppRow({ machine, app, startOpen = false }: PlacedApp & { startOpen?: boolean }): ReactNode {
  const { issues, busy } = usePanel();
  const [open, setOpen] = useState(startOpen);
  const { name } = splitKey(app.key);
  const target = targetOf({ machine, app });
  const online = app.status === "online";
  const problems = issuesOf(issues, target).length;
  const span = liveSpan(machine);
  const usage = liveUsage({ machine, app });
  return (
    <article className="row">
      <div className="row-line">
        <button type="button" className="icon-button toggle" aria-expanded={open} aria-label={`Detalhes de ${name}`} onClick={() => setOpen(!open)}><Icon name="chevron" /></button>
        <h4><a href={appPath(machine.id, app.key)}>{name}</a></h4>
        <Status app={app} busy={busy.get(targetId(target))} />
        <span className="cell trend" data-label="CPU">{online ? <>{percent(app.cpuPercent)}<Plot points={usage.cpu} span={span} max={usage.cpuMax} /></> : "–"}</span>
        <span className="cell trend" data-label="Memória">{online ? <>{megabytes(app.memoryBytes)}<Plot points={usage.memory} span={span} max={usage.memoryMax} /></> : "–"}</span>
        <span className="cell" data-label="No ar há">{online && app.startedAt ? duration(machine.now - app.startedAt) : "–"}</span>
        <span className="cell" data-label="Reinícios">{count(app.restarts)}</span>
        <span className="cell" data-label="Problemas">{problems ? <a className="bad" href={appPath(machine.id, app.key, "issues")}>{count(problems)}</a> : "0"}</span>
        <div className="row-actions"><AppActions machine={machine} app={app} compact /></div>
      </div>
      {open && (
        <div className="row-more">
          {app.error && <p className="problem">{app.error}</p>}
          <AppFacts app={app} />
          <p className="links"><a href={appPath(machine.id, app.key)}>Abrir o painel do app</a><a href={appPath(machine.id, app.key, "logs")}>Ver logs</a></p>
        </div>
      )}
    </article>
  );
}

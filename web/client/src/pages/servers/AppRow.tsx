import { useState, type ReactNode } from "react";
import { insideUsage, liveSpan, liveUsage } from "@/charts/live.ts";
import { Plot, type Point } from "@/charts/Plot.tsx";
import { AppActions } from "@/components/AppActions.tsx";
import { AppCommands } from "@/components/AppCommands.tsx";
import { Icon, type IconName } from "@/components/Icon.tsx";
import { MetricGrid, nodeMetrics, ownMetrics, shortMs } from "@/components/MetricGrid.tsx";
import { Status } from "@/components/Status.tsx";
import { count, duration, megabytes, percent, plural, splitKey } from "@/lib/format.ts";
import { appPath } from "@/lib/route.ts";
import { targetId, targetOf, type PlacedApp } from "@/lib/target.ts";
import { issuesOf, usePanel } from "@/live/PanelContext.ts";

/** Um app em uma linha. Aberto, vira um bloco com os números grandes, as métricas e as ações dele. */
export function AppRow({ machine, app, startOpen = false }: PlacedApp & { startOpen?: boolean }): ReactNode {
  const { issues, busy } = usePanel();
  const [open, setOpen] = useState(startOpen);
  const { name } = splitKey(app.key);
  const target = targetOf({ machine, app });
  const online = app.status === "online";
  const inside = online ? app.inside : undefined;
  const problems = issuesOf(issues, target).length;
  const latency = inside?.http?.p95Ms;
  const status = <Status app={app} busy={busy.get(targetId(target))} />;
  const title = <h4><a href={appPath(machine.id, app.key)}>{name}</a>{app.processes.length > 0 && <sup title={plural(app.processes.length, "processo", "processos")}>x{app.processes.length}</sup>}</h4>;
  const toggle = <button type="button" className="icon-button toggle" aria-expanded={open} aria-label={`Detalhes de ${name}`} onClick={() => setOpen(!open)}><Icon name="chevron" /></button>;

  if (!open) return (
    <article className="row row-line">
      {toggle}{title}{status}
      <Cell icon="cpu" label="CPU" value={online ? percent(app.cpuPercent) : undefined} />
      <Cell icon="memory" label="Memória" value={online ? megabytes(app.memoryBytes) : undefined} />
      <Cell icon="events" label="Atraso do event loop" value={inside && shortMs(inside.loopDelayMs)} />
      <Cell icon="logs" label="Resposta HTTP p95: 95 de cada 100 pedidos foram mais rápidos que isto" value={latency !== undefined ? shortMs(latency) : undefined} />
      <Cell icon="issues" label="Problemas em aberto" value={count(problems)} bad={problems > 0} href={appPath(machine.id, app.key, "issues")} />
      <Cell icon="restart" label="Reinícios" value={count(app.restarts)} plain />
      <div className="row-actions"><AppActions machine={machine} app={app} compact /></div>
    </article>
  );

  const usage = liveUsage({ machine, app });
  const own = inside && ownMetrics(inside);
  const more = inside && insideUsage(inside);
  return (
    <article className="row row-open">
      <div className="row-top">
        {toggle}
        <div className="row-name">
          {title}{status}
          {online && app.startedAt && <p className="muted">no ar há {duration(machine.now - app.startedAt)}</p>}
          {app.ports.length > 0 && <p className="muted">porta {app.ports.join(", ")}</p>}
          {inside && <p className="muted">Node {inside.node.replace(/^v/, "")}</p>}
        </div>
        <Big placed={{ machine, app }} icon="cpu" label="CPU" value={online ? percent(app.cpuPercent) : undefined} points={usage.cpu} max={usage.cpuMax} />
        <Big placed={{ machine, app }} icon="memory" label="Memória" value={online ? megabytes(app.memoryBytes) : undefined} points={usage.memory} max={usage.memoryMax} />
        <Big placed={{ machine, app }} icon="events" label="Event loop" value={inside && shortMs(inside.loopDelayMs)} points={more?.loop} max={more?.loopMax} />
        <Big placed={{ machine, app }} icon="logs" label="Resposta p95" value={latency !== undefined ? shortMs(latency) : undefined} points={more?.p95} max={more?.p95Max} />
        <Big placed={{ machine, app }} icon="issues" label="Problemas" value={count(problems)} bad={problems > 0} href={appPath(machine.id, app.key, "issues")} />
        <Big placed={{ machine, app }} icon="restart" label="Reinícios" value={count(app.restarts)} plain />
        <div className="row-buttons">
          <AppActions machine={machine} app={app} />
          <a className="button secondary" href={appPath(machine.id, app.key, "logs")}><Icon name="logs" />Ver logs</a>
          <a className="button secondary" href={appPath(machine.id, app.key)}><Icon name="overview" />Painel do app</a>
        </div>
      </div>
      {app.error && <p className="problem">{app.error}</p>}
      {inside && <section className="row-section"><h5>Node.js</h5><MetricGrid items={nodeMetrics(inside)} /></section>}
      {own && own.length > 0 && <section className="row-section"><h5>Do app</h5><MetricGrid items={own} /></section>}
      {inside && inside.actions.length > 0 && <section className="row-section"><h5>Ações</h5><AppCommands machine={machine} app={app} /></section>}
    </article>
  );
}

interface CellProps {
  icon: IconName;
  label: string;
  value?: string;
  bad?: boolean;
  /** Um número que não é bom nem ruim. */
  plain?: boolean;
  href?: string;
}

const toneOf = ({ value, bad, plain }: CellProps) => (value === undefined ? "none" : bad ? "bad" : plain ? "plain" : "good");

function Cell(props: CellProps): ReactNode {
  const { icon, label, value, href } = props;
  const content = <><Icon name={icon} /><span>{value ?? "–"}</span></>;
  const common = { className: "cell", "data-tone": toneOf(props), "data-label": label, title: label };
  return href ? <a {...common} href={href} aria-label={`${label}: ${value}`}>{content}</a> : <span {...common}>{content}</span>;
}

function Big({ placed, points, max, ...props }: CellProps & { placed: PlacedApp; points?: Point[]; max?: number }): ReactNode {
  const { icon, label, value, href } = props;
  const content = (
    <>
      <span className="big-label"><Icon name={icon} />{label}</span>
      <strong>{value ?? "–"}</strong>
      {value !== undefined && points && points.length > 0 && max !== undefined && <Plot points={points} span={liveSpan(placed.machine)} max={max} />}
    </>
  );
  return href ? <a className="big" data-tone={toneOf(props)} href={href}>{content}</a> : <div className="big" data-tone={toneOf(props)}>{content}</div>;
}

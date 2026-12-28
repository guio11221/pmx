import { useState, type ReactNode } from "react";
import type { LinkApp } from "../../../src/shared/link.ts";
import type { IssueInfo, MachineInfo } from "../../shared/api.ts";
import { Plot, type Point, type Span } from "./Chart.tsx";
import { ConnectSteps, RemoveMachine, RenewToken } from "./Connect.tsx";
import { ago, count, duration, gigabytes, isActive, megabytes, percent, plural, splitKey } from "./format.ts";
import { Icon } from "./Icon.tsx";
import { appPath } from "./route.ts";
import { AppActions, Status, type Act } from "./Status.tsx";
import { targetId } from "./useLive.ts";

export const LIVE_MS = 5 * 60_000;
export const LIVE_GAP_MS = 15_000;
/** Sem um mínimo, um app parado em 0,1% pareceria ocupado. */
export const MIN_CPU_SCALE = 5;
/** Com poucos apps, já aparecem abertos. */
const OPEN_BY_DEFAULT = 2;

interface Shared {
  /** Problemas em aberto. */
  issues: IssueInfo[];
  busy: ReadonlyMap<string, string>;
  onAct: Act;
}

/** A tela principal: cada servidor e os apps dele. */
export function ServersPage({ machines, ...shared }: Shared & { machines: MachineInfo[] }): ReactNode {
  // Continua aqui até a primeira máquina chegar, para o comando com o token não sumir da tela.
  const [welcome, setWelcome] = useState(machines.length === 0);
  if (!welcome && !machines.length) setWelcome(true); // O último foi removido.
  if (welcome && !machines.some((m) => m.online)) {
    return (
      <section className="panel welcome">
        <h1>Conecte seu primeiro servidor</h1>
        <p className="muted">O painel gera um token, você roda um comando na máquina, e os apps dela aparecem aqui.</p>
        <ConnectSteps machines={machines} onDone={() => setWelcome(false)} />
      </section>
    );
  }
  const total = machines.reduce((sum, m) => sum + m.apps.length, 0);
  return <>{machines.map((m) => <Server key={m.id} machine={m} openApps={total <= OPEN_BY_DEFAULT} {...shared} />)}</>;
}

function Server({ machine, openApps, ...shared }: Shared & { machine: MachineInfo; openApps: boolean }): ReactNode {
  const [dialog, setDialog] = useState<"token" | "remove">();
  const { system, online, daemon } = machine;
  const projects = [...Map.groupBy(machine.apps, (a) => splitKey(a.key).project)];
  return (
    <section className="server" aria-label={`Servidor ${machine.name}`}>
      <header className="server-head">
        <h1><Icon name="servers" />{machine.name}</h1>
        <ul className="specs">
          {!online && <li className="bad">{machine.lastSeenAt ? `desconectado ${ago(machine.lastSeenAt)}` : "nunca se conectou"}</li>}
          {online && !daemon && <li className="wait">PMX parado</li>}
          {system && (
            <>
              <li title="CPU do servidor inteiro"><Icon name="cpu" />{percent(system.cpuPercent)}</li>
              <li title="Memória do servidor inteiro"><Icon name="memory" />{gigabytes(system.memoryBytes)} de {gigabytes(system.totalMemoryBytes)}</li>
              <li className="spec-extra">{system.cpuModel} x{system.cores}</li>
              <li className="spec-extra">Node {system.node}</li>
            </>
          )}
          {machine.version && <li>PMX {machine.version}</li>}
          {machine.hostname && <li className="spec-extra">{machine.hostname}</li>}
          {system && <li className="spec-extra">ligado há {duration(system.uptimeMs)}</li>}
        </ul>
        <div className="buttons">
          <button type="button" onClick={() => setDialog("token")}><Icon name="key" />Token</button>
          <button type="button" className="danger" onClick={() => setDialog("remove")}><Icon name="close" />Remover servidor</button>
        </div>
      </header>
      {projects.map(([project, apps]) => {
        const active = apps.filter(isActive).map((a) => a.key);
        const idle = apps.filter((a) => !isActive(a)).map((a) => a.key);
        return (
          <section key={project} className="project" aria-label={`Projeto ${project}`}>
            <header>
              <h2>{project}</h2>
              <span className="muted">{apps.filter((a) => a.status === "online").length} de {plural(apps.length, "app", "apps")} rodando</span>
              {apps.length > 1 && (
                <div className="buttons quiet">
                  {idle.length > 0 && <button type="button" onClick={() => shared.onAct(machine.id, "start", idle)}>Iniciar todos</button>}
                  {active.length > 0 && <button type="button" onClick={() => shared.onAct(machine.id, "restart", active)}>Reiniciar todos</button>}
                  {active.length > 0 && <button type="button" onClick={() => shared.onAct(machine.id, "stop", active)}>Parar todos</button>}
                </div>
              )}
            </header>
            {apps.map((app) => <AppRow key={app.key} machine={machine} app={app} startOpen={openApps} {...shared} />)}
          </section>
        );
      })}
      {!machine.apps.length && <p className="panel muted">{emptyText(machine)}</p>}
      {dialog === "token" && <RenewToken machine={machine} onClose={() => setDialog(undefined)} />}
      {dialog === "remove" && <RemoveMachine machine={machine} onClose={() => setDialog(undefined)} />}
    </section>
  );
}

function emptyText({ online, daemon, lastSeenAt }: MachineInfo): ReactNode {
  if (!online && !lastSeenAt) return "Esperando a primeira conexão. Se perdeu o comando, gere outro em Token.";
  if (!online) return <>Volta sozinho quando o PMX abrir nessa máquina. Para conferir lá: <code>pmx link</code></>;
  if (!daemon) return <>O PMX está parado nessa máquina. Abra com <code>pmx start</code>.</>;
  return <>Nenhum app ainda. Na pasta do projeto, rode <code>pmx init</code> e <code>pmx start</code>.</>;
}

export function AppRow({ machine, app, startOpen = false, issues, busy, onAct }: Shared & { machine: MachineInfo; app: LinkApp; startOpen?: boolean }): ReactNode {
  const [open, setOpen] = useState(startOpen);
  const { name } = splitKey(app.key);
  const target = { machineId: machine.id, key: app.key };
  const working = busy.get(targetId(target));
  const online = app.status === "online";
  const problems = issues.filter((i) => i.machineId === machine.id && i.key === app.key).length;
  return (
    <article className={open ? "row open" : "row"}>
      <div className="row-line">
        <button type="button" className="toggle" aria-expanded={open} aria-label={`Detalhes de ${name}`} onClick={() => setOpen(!open)}><Icon name="chevron" /></button>
        <h3><a href={appPath(machine.id, app.key)}>{name}</a></h3>
        <Status app={app} busy={working} />
        <span className="cell" title="CPU"><Icon name="cpu" />{online ? percent(app.cpuPercent) : "–"}</span>
        <span className="cell" title="Memória"><Icon name="memory" />{online ? megabytes(app.memoryBytes) : "–"}</span>
        <a className={problems ? "cell bad" : "cell"} title="Problemas em aberto" href={appPath(machine.id, app.key, "issues")}><Icon name="issues" />{problems}</a>
        <span className="cell cell-restarts" title="Reinícios"><Icon name="restart" />{app.restarts}</span>
      </div>
      {open && (
        <div className="row-more">
          <div className="row-top">
            <Tiles app={app} machine={machine} problems={problems} />
            <div className="stack-buttons">
              <AppActions machineId={machine.id} app={app} busy={working} onAct={onAct} />
              <a className="button" href={appPath(machine.id, app.key, "logs")}><Icon name="logs" />Ver logs</a>
            </div>
          </div>
          {app.error && <p className="problem">{app.error}</p>}
          <Facts app={app} />
        </div>
      )}
    </article>
  );
}

/** Os números do momento, com os últimos cinco minutos atrás. */
export function Tiles({ app, machine, problems }: { app: LinkApp; machine: MachineInfo; problems: number }): ReactNode {
  const online = app.status === "online";
  const span: Span = { from: machine.now - LIVE_MS, to: machine.now, gapMs: LIVE_GAP_MS };
  const points = (read: (s: LinkApp["samples"][number]) => number): Point[] => app.samples.map((s) => ({ at: s.at, value: read(s) }));
  const cpu = points((s) => s.cpuPercent);
  const events = machine.events.filter((e) => e.app === app.key);
  return (
    <div className="tiles">
      <div className="tile">
        <span>CPU</span><strong>{online ? percent(app.cpuPercent) : "–"}</strong>
        <Plot points={cpu} span={span} max={Math.max(MIN_CPU_SCALE, ...cpu.map((p) => p.value))} events={events} />
      </div>
      <div className="tile">
        <span>Memória</span><strong>{online ? megabytes(app.memoryBytes) : "–"}</strong>
        <Plot points={points((s) => s.memoryBytes)} span={span} max={Math.max(app.maxMemoryBytes ?? 0, app.peakMemoryBytes) * 1.1} events={events} />
      </div>
      <div className="tile"><span>No ar há</span><strong>{online && app.startedAt ? duration(machine.now - app.startedAt) : "–"}</strong></div>
      <div className="tile"><span>Problemas</span><strong className={problems ? "bad" : ""}>{count(problems)}</strong></div>
      <div className="tile"><span>Reinícios</span><strong>{count(app.restarts)}</strong></div>
    </div>
  );
}

const HEALTH = { starting: "iniciando", healthy: "respondendo", unhealthy: "sem resposta" };

export function Facts({ app }: { app: LinkApp }): ReactNode {
  const facts: Array<[string, string | undefined]> = [
    ["Id", String(app.id)],
    ["Portas", app.ports.join(", ")],
    ["Saúde", app.health && HEALTH[app.health]],
    ["Processos", app.processes.length ? app.processes.map((p) => p.pid).join(", ") : undefined],
    ["Pico de memória", app.peakMemoryBytes ? megabytes(app.peakMemoryBytes) : undefined],
    ["Limite de memória", app.maxMemoryBytes ? megabytes(app.maxMemoryBytes) : undefined],
    ["Comando", app.command],
    ["Pasta", app.cwd],
  ];
  return <dl className="facts">{facts.map(([term, value]) => value && <div key={term}><dt>{term}</dt><dd>{value}</dd></div>)}</dl>;
}

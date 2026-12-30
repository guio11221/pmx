import type { ReactNode } from "react";
import type { AppHours, AppUptime, HourPoint } from "@web/api.ts";
import { DayMap } from "@/charts/HourMap.tsx";
import { countErrors, lastHours } from "@/charts/hours.ts";
import { AppActions } from "@/components/AppActions.tsx";
import { Icon } from "@/components/Icon.tsx";
import { Menu } from "@/components/Menu.tsx";
import { offText } from "@/components/OffNotice.tsx";
import { Status, StatusLabel } from "@/components/Status.tsx";
import { canDo } from "@/lib/access.ts";
import { isActive } from "@/lib/appStatus.ts";
import { count, duration, megabytes, percent, plural, splitKey } from "@/lib/format.ts";
import { describeLimit } from "@/lib/limits.ts";
import { describeRepo, needsSync, releaseOf, siteOf, stateOf, type PlacedRepo } from "@/lib/repos.ts";
import { appPath, projectPath, serverPath } from "@/lib/route.ts";
import { targetId, targetOf } from "@/lib/target.ts";
import { recentHours, shareOf, uptimeText } from "@/lib/uptime.ts";
import { usePanel } from "@/live/PanelContext.ts";
import { useAppControls } from "@/live/useAppControls.ts";
import type { Row } from "@/pages/servers/processes.ts";
import { repoOf, type ProjectGroup } from "./groupProjects.ts";

interface Props {
  group: ProjectGroup;
  /** Só os que passaram pelos filtros. */
  rows: Row[];
  /** As últimas 24 horas. Ausentes enquanto não chegam. */
  hours?: AppHours[];
  uptime?: AppUptime[];
  opened?: string;
}

/** Um projeto: onde está, em que versão, como vai e, embaixo, os apps dele. */
export function ProjectBlock({ group, rows, hours, uptime, opened }: Props): ReactNode {
  const { openSync, openTerminal } = usePanel();
  const { start, restart, stop } = useAppControls();
  const { machine, project, kind, label } = group;
  const own = new Set(group.rows.map((row) => row.id));
  const hoursOf = new Map(hours?.filter((a) => own.has(targetId(a))).map((a) => [targetId(a), a.hours]));
  const share = uptime && shareOf(uptime.filter((a) => own.has(targetId(a))).flatMap((a) => recentHours(a.hours, 24)));
  const errors = hours && [...hoursOf.values()].reduce((sum, points) => sum + countErrors(lastHours(points)), 0);
  const placed = repoOf(machine, project);
  const operates = canDo(machine, "operate", project);
  const off = group.rows.every(({ app }) => app.off);
  const first = group.rows[0]!;
  return (
    <section className="block" data-kind={kind} aria-label={`Projeto ${project}, em ${machine.name}`}>
      <header>
        <div className="block-id">
          <h2><a href={projectPath(machine.id, project)}>{project}</a></h2>
          <StatusLabel kind={kind}>{label}</StatusLabel>
          <p className="block-meta">
            <a href={serverPath(machine.id)} title="Servidor"><Icon name="servers" />{machine.name}</a>
            {placed && <Version placed={placed} />}
          </p>
        </div>
        <dl className="figures">
          <div><dt>Apps no ar</dt><dd>{group.running}<small> de {group.rows.length}</small></dd></div>
          <div><dt>CPU</dt><dd>{group.running ? percent(group.cpu) : "–"}</dd></div>
          <div><dt>Memória</dt><dd>{group.running ? megabytes(group.memory) : "–"}</dd></div>
          <div><dt>No ar, 24 h</dt><dd>{uptimeText(share)}</dd></div>
          <div><dt>Erros, 24 h</dt><dd className={errors ? "bad" : undefined}>{errors === undefined ? "–" : count(errors)}</dd></div>
        </dl>
        <div className="block-tools">
          <a className="button secondary" href={projectPath(machine.id, project, "logs")}><Icon name="logs" />Logs</a>
          <Menu label={`Ações de ${project}`} items={[
            operates && { label: "Iniciar os parados", icon: "start", disabled: off || group.running === group.rows.length, onSelect: () => start(group.rows) },
            operates && { label: "Reiniciar os que rodam", icon: "restart", disabled: off || !group.running, onSelect: () => restart(group.rows.filter((r) => isActive(r.app))) },
            operates && { label: "Parar todos", icon: "stop", disabled: off || !group.running, onSelect: () => stop(group.rows) },
            placed && { label: `Sincronizar com o ${siteOf(placed.repo)}`, icon: "sync", onSelect: () => openSync(placed) },
            machine.terminal?.enabled && { label: "Abrir terminal na pasta", icon: "terminal", onSelect: () => openTerminal(machine.id, { key: first.app.key }) },
          ]} />
        </div>
      </header>
      {off && <p className="block-note">{offText(machine)}</p>}
      <table>
        <thead>
          <tr>
            <th scope="col" data-column="name">App</th><th scope="col" data-column="status">Situação</th><th scope="col" data-column="day">Últimas 24 horas</th>
            <th scope="col" data-column="cpu">CPU</th><th scope="col" data-column="memory">Memória</th><th scope="col" data-column="uptime">No ar há</th><th data-column="tools" aria-label="Ações" />
          </tr>
        </thead>
        <tbody>{rows.map((row) => <AppRow key={row.id} row={row} points={hours && (hoursOf.get(row.id) ?? [])} opened={opened === row.id} />)}</tbody>
      </table>
    </section>
  );
}

/** O ramo e se há algo a baixar ou enviar. Quando há, abre a sincronização. */
function Version({ placed }: { placed: PlacedRepo }): ReactNode {
  const { openSync } = usePanel();
  const release = releaseOf(placed);
  const text = describeRepo(placed.repo, release);
  const state = stateOf(placed.repo, release);
  return (
    <>
      <span title="Ramo do Git"><Icon name="git" />{placed.repo.branch}</span>
      {needsSync(placed) || state === "login" ? <button type="button" className="sync-tag" data-state={state} onClick={() => openSync(placed)}><Icon name="sync" />{text}</button> : <span className="block-synced">{text}</span>}
    </>
  );
}

function AppRow({ row, points, opened }: { row: Row; points?: HourPoint[]; opened: boolean }): ReactNode {
  const { busy, inspect } = usePanel();
  const { menu } = useAppControls();
  const { machine, app, id, issues } = row;
  const online = app.status === "online";
  const { name } = splitKey(app.key);
  const over = new Map(machine.overLimits.filter((o) => o.key === app.key).map((o) => [o.metric, describeLimit(o)]));
  const open = () => inspect(targetOf(row));
  const none = <span className="muted">–</span>;
  return (
    // A linha inteira abre os detalhes com o mouse. No teclado, é o botão com o nome.
    <tr data-opened={opened || undefined} onClick={() => getSelection()?.isCollapsed !== false && open()}>
      <td data-column="name">
        <button type="button" className="app-name" aria-expanded={opened} onClick={(e) => { e.stopPropagation(); open(); }}>{name}</button>
        <small>{app.ports.length > 0 ? `porta ${app.ports.join(", ")}` : app.command}</small>
      </td>
      <td data-column="status">
        <Status app={app} busy={busy.get(id)} />
        {issues > 0 && <a className="issue-count" href={appPath(machine.id, app.key, "issues")} onClick={(e) => e.stopPropagation()}>{plural(issues, "problema", "problemas")}</a>}
        {app.error && <small className="bad" title={app.error}>{app.error}</small>}
      </td>
      <td data-column="day">{points && <DayMap points={points} />}</td>
      <td data-column="cpu" className={over.has("cpu") ? "bad" : undefined} title={over.get("cpu")}>{online ? percent(app.cpuPercent) : none}</td>
      <td data-column="memory" className={over.has("memory") ? "bad" : undefined} title={over.get("memory")}>{online ? megabytes(app.memoryBytes) : none}</td>
      <td data-column="uptime">{online && app.startedAt ? duration(machine.now - app.startedAt) : none}</td>
      <td data-column="tools" onClick={(e) => e.stopPropagation()}><AppActions machine={machine} app={app} compact /><Menu label={`Mais ações de ${name}`} items={menu(row)} /></td>
    </tr>
  );
}

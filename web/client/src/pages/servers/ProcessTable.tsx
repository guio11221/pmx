import { useEffect, useRef, type ReactNode } from "react";
import { liveSpan, liveUsage } from "@/charts/live.ts";
import { Plot } from "@/charts/Plot.tsx";
import { AppActions } from "@/components/AppActions.tsx";
import { Icon } from "@/components/Icon.tsx";
import { Menu } from "@/components/Menu.tsx";
import { shortMs } from "@/components/MetricGrid.tsx";
import { Status } from "@/components/Status.tsx";
import { isActive } from "@/lib/appStatus.ts";
import { ago, count, duration, megabytes, percent, splitKey } from "@/lib/format.ts";
import { describeLimit } from "@/lib/limits.ts";
import { appPath, logsPath, projectPath, serverPath } from "@/lib/route.ts";
import { targetOf } from "@/lib/target.ts";
import { usePanel } from "@/live/PanelContext.ts";
import { useAppControls } from "@/live/useAppControls.ts";
import { SyncTag } from "@/pages/sync/SyncNotices.tsx";
import { emptyColumns, type Grouping, type Row, type SortColumn, type Sorting } from "./processes.ts";

const COLUMNS: Array<{ id: SortColumn; label: string; title?: string }> = [
  { id: "name", label: "App" },
  { id: "status", label: "Situação" },
  { id: "cpu", label: "CPU" },
  { id: "memory", label: "Memória" },
  { id: "loop", label: "Event loop", title: "Quanto uma tarefa espera a vez dentro do app" },
  { id: "requests", label: "Pedidos/min", title: "Chamadas HTTP que o app recebeu no último minuto" },
  { id: "latency", label: "Resposta p95", title: "95 de cada 100 pedidos foram mais rápidos que isto" },
  { id: "uptime", label: "No ar há" },
  { id: "restarts", label: "Reinícios" },
  { id: "issues", label: "Problemas", title: "Em aberto" },
];
/** Mais que isto do limite de memória já merece atenção. */
const NEAR_LIMIT = 0.85;

interface Props {
  groups: Array<{ id: string; title: string; rows: Row[] }>;
  grouping: Grouping;
  sorting?: Sorting;
  onSort: (sorting: Sorting | undefined) => void;
  selected: ReadonlySet<string>;
  onSelect: (ids: string[], on: boolean) => void;
  /** O app aberto ao lado. */
  opened?: string;
}

export function ProcessTable({ groups, grouping, sorting, onSort, selected, onSelect, opened }: Props): ReactNode {
  const { machines } = usePanel();
  const rows = groups.flatMap((g) => g.rows);
  const ids = rows.map((r) => r.id);
  const hidden = emptyColumns(rows).filter((column) => column !== sorting?.column);
  /** Um clique ordena, o segundo inverte e o terceiro volta à ordem do PMX. Números começam do maior. */
  const sort = (column: SortColumn) => {
    const first = column !== "name" && column !== "status";
    if (sorting?.column !== column) onSort({ column, descending: first });
    else onSort(sorting.descending === first ? { column, descending: !first } : undefined);
  };
  return (
    <div className="process-table table" data-hidden={hidden.join(" ")}>
      <table>
        <thead>
          <tr>
            <th className="check"><Check label="Selecionar todos" ids={ids} selected={selected} onSelect={onSelect} /></th>
            {COLUMNS.map(({ id, label, title }) => (
              <th key={id} scope="col" data-column={id} aria-sort={sorting?.column === id ? (sorting.descending ? "descending" : "ascending") : undefined}>
                <button type="button" title={title} onClick={() => sort(id)}>{label}{sorting?.column === id && <Icon name={sorting.descending ? "down" : "up"} />}</button>
              </th>
            ))}
            <th aria-label="Ações" />
          </tr>
        </thead>
        {groups.map((group) => {
          // Um projeto com um app só dispensa o título: seriam duas linhas dizendo o mesmo.
          const alone = grouping === "project" && group.rows.length === 1;
          const titled = group.title !== "" && !alone;
          return (
            <tbody key={group.id} data-titled={titled || undefined}>
              {titled && <GroupRow title={group.title} tagged={grouping === "project"} href={grouping === "server" ? serverPath(group.id) : projectPath(group.id)} rows={group.rows} selected={selected} onSelect={onSelect} />}
              {group.rows.map((row) => <AppRow key={row.id} row={row} tagged={group.title !== "" && !(titled && grouping === "project")} place={grouping === "server" ? splitKey(row.app.key).project : machines.length > 1 ? row.machine.name : ""} project={grouping === "none" || (alone && group.title !== "")} selected={selected.has(row.id)} opened={opened === row.id} onSelect={onSelect} />)}
            </tbody>
          );
        })}
        {rows.length > 1 && <Totals rows={rows} />}
      </table>
    </div>
  );
}

/** A soma do que está à vista. */
function Totals({ rows }: { rows: Row[] }): ReactNode {
  const running = rows.filter((r) => r.app.status === "online");
  const sum = (read: (row: Row) => number, from = running) => from.reduce((total, row) => total + read(row), 0);
  const values: Partial<Record<SortColumn, ReactNode>> = {
    status: `${count(running.length)} de ${count(rows.length)} rodando`,
    cpu: percent(sum((r) => r.app.cpuPercent)), memory: megabytes(sum((r) => r.app.memoryBytes)),
    requests: count(sum((r) => r.app.inside?.http?.perMinute ?? 0)), restarts: count(sum((r) => r.app.restarts, rows)), issues: count(sum((r) => r.issues, rows)),
  };
  return (
    <tfoot>
      <tr>
        <td className="check" />
        <th scope="row" data-column="name">Total</th>
        {COLUMNS.slice(1).map(({ id }) => <td key={id} data-column={id}>{values[id]}</td>)}
        <td className="row-end" />
      </tr>
    </tfoot>
  );
}

function GroupRow({ title, tagged, href, rows, selected, onSelect }: { title: string; tagged: boolean; href: string; rows: Row[]; selected: ReadonlySet<string>; onSelect: Props["onSelect"] }): ReactNode {
  const { start, stop, restart, clearLogs } = useAppControls();
  const running = rows.filter((r) => r.app.status === "online");
  const sum = (read: (row: Row) => number) => running.reduce((total, row) => total + read(row), 0);
  return (
    <tr className="group-row">
      <td className="check"><Check label={`Selecionar ${title}`} ids={rows.map((r) => r.id)} selected={selected} onSelect={onSelect} /></td>
      <th scope="rowgroup" colSpan={2}>{!tagged && <Icon name="servers" />}<a href={href}>{title}</a><small>{running.length} de {rows.length} rodando</small>{tagged && <SyncTag apps={rows} />}</th>
      <td data-column="cpu">{percent(sum((r) => r.app.cpuPercent))}</td>
      <td data-column="memory">{megabytes(sum((r) => r.app.memoryBytes))}</td>
      {COLUMNS.slice(4).map(({ id }) => <td key={id} data-column={id} />)}
      <td className="row-end">
        <Menu label={`Ações de ${title}`} items={[
          { label: "Iniciar os parados", icon: "start", disabled: rows.every((r) => r.app.off || isActive(r.app)), onSelect: () => start(rows) },
          { label: "Reiniciar os que estão rodando", icon: "restart", disabled: !running.length, onSelect: () => restart(rows.filter((r) => isActive(r.app))) },
          { label: "Parar todos", icon: "stop", disabled: !running.length, onSelect: () => stop(rows) },
          { label: "Ver os logs", icon: "logs", onSelect: () => { location.hash = logsPath(rows.map(targetOf)); } },
          { label: "Limpar os logs", icon: "trash", danger: true, disabled: rows.some((r) => !r.app.settings), onSelect: () => clearLogs(rows) },
        ]} />
      </td>
    </tr>
  );
}

function AppRow({ row, tagged, place, project, selected, opened, onSelect }: { row: Row; tagged: boolean; place: string; project: boolean; selected: boolean; opened: boolean; onSelect: Props["onSelect"] }): ReactNode {
  const { busy, inspect } = usePanel();
  const { menu } = useAppControls();
  const { machine, app, id, issues } = row;
  const online = app.status === "online";
  const inside = online ? app.inside : undefined;
  const usage = liveUsage(row);
  const span = liveSpan(machine);
  const names = splitKey(app.key);
  const over = new Map(machine.overLimits.filter((o) => o.key === app.key).map((o) => [o.metric, describeLimit(o)]));
  const nearLimit = app.maxMemoryBytes !== undefined && app.memoryBytes > app.maxMemoryBytes * NEAR_LIMIT;
  const open = () => inspect(targetOf(row));
  const none = <span className="muted">–</span>;
  return (
    // A linha inteira abre os detalhes com o mouse. No teclado, é o botão com o nome.
    <tr data-opened={opened || undefined} data-selected={selected || undefined} onClick={() => getSelection()?.isCollapsed !== false && open()}>
      <td className="check" onClick={(e) => e.stopPropagation()}><Check label={`Selecionar ${names.name}`} ids={[id]} selected={selected ? new Set([id]) : NONE} onSelect={onSelect} /></td>
      <td data-column="name">
        <button type="button" className="app-name" aria-expanded={opened} onClick={(e) => { e.stopPropagation(); open(); }}>{names.name}</button>
        {tagged && <SyncTag apps={[row]} />}
        <small>{[project && names.project !== names.name && names.project, place, app.ports.length > 0 && `:${app.ports.join(", :")}`].filter(Boolean).join(" · ")}</small>
      </td>
      <td data-column="status"><Status app={app} busy={busy.get(id)} />{app.off && <small>{machine.online || !machine.lastSeenAt ? "PMX desligado" : `visto ${ago(machine.lastSeenAt)}`}</small>}{app.error && <small className="row-error" title={app.error}>{app.error}</small>}</td>
      <td data-column="cpu">{online ? <Spark value={percent(app.cpuPercent)} bad={over.has("cpu")} title={over.get("cpu")}><Plot points={usage.cpu} span={span} max={usage.cpuMax} /></Spark> : none}</td>
      <td data-column="memory">{online ? <Spark value={megabytes(app.memoryBytes)} bad={nearLimit || over.has("memory")} title={over.get("memory") ?? (app.maxMemoryBytes ? `Limite de ${megabytes(app.maxMemoryBytes)}` : undefined)}><Plot points={usage.memory} span={span} max={usage.memoryMax} /></Spark> : none}</td>
      <td data-column="loop">{inside ? shortMs(inside.loopDelayMs) : none}</td>
      <td data-column="requests">{inside?.http ? <>{count(inside.http.perMinute)}{inside.http.failuresPerMinute > 0 && <small className="bad" title="Respostas 5xx"> {count(inside.http.failuresPerMinute)} falhas</small>}</> : none}</td>
      <td data-column="latency">{inside?.http?.p95Ms !== undefined ? <span className={over.has("latency") ? "bad" : undefined} title={over.get("latency")}>{shortMs(inside.http.p95Ms)}</span> : none}</td>
      <td data-column="uptime">{online && app.startedAt ? duration(machine.now - app.startedAt) : none}</td>
      <td data-column="restarts">{app.off ? none : app.restarts ? count(app.restarts) : <span className="muted">0</span>}</td>
      <td data-column="issues">{issues ? <a className="bad" href={appPath(machine.id, app.key, "issues")} onClick={(e) => e.stopPropagation()}>{count(issues)}</a> : <span className="muted">0</span>}</td>
      <td className="row-end" onClick={(e) => e.stopPropagation()}><AppActions machine={machine} app={app} compact /><Menu label={`Mais ações de ${names.name}`} items={menu(row)} /></td>
    </tr>
  );
}

const NONE: ReadonlySet<string> = new Set();

function Spark({ value, bad, title, children }: { value: string; bad?: boolean; title?: string; children: ReactNode }): ReactNode {
  return <div className="spark" title={title}>{children}<span className={bad ? "bad" : undefined}>{value}</span></div>;
}

/** Marca um ou vários. Com só uma parte marcada, mostra o traço. */
function Check({ label, ids, selected, onSelect }: { label: string; ids: string[]; selected: ReadonlySet<string>; onSelect: Props["onSelect"] }): ReactNode {
  const input = useRef<HTMLInputElement>(null);
  const on = ids.filter((id) => selected.has(id)).length;
  useEffect(() => {
    input.current!.indeterminate = on > 0 && on < ids.length;
  });
  return <input ref={input} type="checkbox" aria-label={label} checked={ids.length > 0 && on === ids.length} disabled={!ids.length} onChange={(e) => onSelect(ids, e.target.checked)} />;
}

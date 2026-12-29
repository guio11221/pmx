import { useState, type ReactNode } from "react";
import type { IssueInfo, IssueStatus, LogTarget } from "@web/api.ts";
import { ErrorBars } from "@/charts/ErrorBars.tsx";
import { countErrors, sumErrors } from "@/charts/hours.ts";
import { Empty, Panel } from "@/components/Panel.tsx";
import { Segmented } from "@/components/Segmented.tsx";
import { canDo } from "@/lib/access.ts";
import { ago, count, shortKey } from "@/lib/format.ts";
import { issuePath } from "@/lib/route.ts";
import { useApi } from "@/lib/useApi.ts";
import { issuesOf, usePanel } from "@/live/PanelContext.ts";
import { ACTIONS, KINDS, setStatus, VIEWS } from "./issues.ts";

const SORTS = { recent: "Mais recentes", count: "Mais frequentes" };
const VIEW_LABELS: Record<IssueStatus, string> = { open: VIEWS.open.label, resolved: VIEWS.resolved.label, ignored: VIEWS.ignored.label };

/** Problemas agrupados. Com `target`, só os de um app. */
export function IssueList({ target }: { target?: LogTarget }): ReactNode {
  const { machines, issuesVersion, fail } = usePanel();
  const [view, setView] = useState<IssueStatus>("open");
  const [sort, setSort] = useState<keyof typeof SORTS>("recent");
  const [app, setApp] = useState("");
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const { data, problem } = useApi<IssueInfo[]>(`/api/issues?status=${view}`, issuesVersion);

  const mine = target ? issuesOf(data ?? [], target) : (data ?? []);
  const apps = [...new Set(mine.map((i) => i.key))].sort();
  const issues = mine.filter((i) => !app || i.key === app).sort((a, b) => (sort === "count" ? b.count - a.count : b.lastSeenAt - a.lastSeenAt));
  const canSolve = (issue: IssueInfo) => machines.some((m) => m.id === issue.machineId && canDo(m, "operate", issue.key));
  const solvable = issues.filter(canSolve);
  const chosen = solvable.filter((i) => picked.has(i.id)).map((i) => i.id);
  const hours = issues.map((i) => i.hours);
  const toggle = (ids: string[], on: boolean) => setPicked((old) => new Set(on ? [...old, ...ids] : [...old].filter((id) => !ids.includes(id))));
  const nameOf = new Map(machines.map((m) => [m.id, m.name]));
  const apply = (status: IssueStatus) => () => setStatus(chosen, status).then(() => setPicked(new Set()), (e: Error) => fail(e.message));

  return (
    <>
      <div className="toolbar">
        <Segmented label="Situação" options={VIEW_LABELS} value={view} onChange={(next) => { setView(next); setApp(""); setPicked(new Set()); }} />
        {!target && (apps.length > 1 || app) && (
          <select aria-label="App" value={app} onChange={(e) => setApp(e.target.value)}>
            <option value="">Todos os apps</option>
            {[...new Set([...apps, ...(app ? [app] : [])])].map((key) => <option key={key}>{key}</option>)}
          </select>
        )}
        <select aria-label="Ordem" value={sort} onChange={(e) => setSort(e.target.value as keyof typeof SORTS)}>
          {Object.entries(SORTS).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
        </select>
      </div>
      {problem && <p className="problem">{problem}</p>}
      {issues.length > 0 && <Panel title={`${count(countErrors(sumErrors(hours)))} ocorrências nas últimas 24 horas`}><ErrorBars points={sumErrors(hours)} axis /></Panel>}
      <Panel flush>
        {solvable.length > 0 && (
          <div className="issues-head">
            <label><input type="checkbox" checked={chosen.length === solvable.length} onChange={(e) => toggle(solvable.map((i) => i.id), e.target.checked)} />{chosen.length ? `${count(chosen.length)} de ${count(solvable.length)} escolhidos` : "Escolher todos"}</label>
            <div className="buttons">{ACTIONS[view].map(({ status, label }) => <button key={status} type="button" disabled={!chosen.length} onClick={apply(status)}>{label}</button>)}</div>
          </div>
        )}
        {!issues.length && !problem && <Empty>{data ? VIEWS[view].empty : "Carregando…"}</Empty>}
        <ul className="issues">
          {issues.map((issue) => (
            <li key={issue.id}>
              <input type="checkbox" aria-label={`Escolher ${issue.title}`} disabled={!canSolve(issue)} checked={picked.has(issue.id)} onChange={(e) => toggle([issue.id], e.target.checked)} />
              <div className="issue-text">
                <a href={issuePath(issue.id)}>{issue.title}</a>
                <p className="muted"><span className="tag" data-kind={issue.kind}>{KINDS[issue.kind]}</span>{!target && <span>{shortKey(issue.key)}{machines.length > 1 && ` em ${nameOf.get(issue.machineId) ?? "?"}`}</span>}{issue.source && <code>{issue.source}</code>}</p>
              </div>
              <small className="issue-when">{ago(issue.lastSeenAt)}</small>
              <ErrorBars points={issue.hours} />
              <p className="issue-count"><strong>{count(issue.count)}</strong><small>{issue.count === 1 ? "vez" : "vezes"}</small></p>
            </li>
          ))}
        </ul>
      </Panel>
    </>
  );
}

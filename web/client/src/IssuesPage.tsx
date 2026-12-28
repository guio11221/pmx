import { useState, type ReactNode } from "react";
import type { HourPoint, IssueDetail, IssueInfo, IssueStatus, LogTarget, MachineInfo } from "../../shared/api.ts";
import { api, useApi } from "./api.ts";
import { ago, count, dateTime, plural } from "./format.ts";
import { ErrorBars } from "./Hours.tsx";
import { appPath, issuePath } from "./route.ts";
import { targetId } from "./useLive.ts";

const VIEWS: Record<IssueStatus, { label: string; empty: string }> = {
  open: { label: "Em aberto", empty: "Nenhum problema em aberto. Erros que aparecerem nos logs e quedas dos apps ficam aqui." },
  resolved: { label: "Resolvidos", empty: "Nenhum problema resolvido." },
  ignored: { label: "Ignorados", empty: "Nenhum problema ignorado." },
};
const SORTS = { recent: "Mais recentes", count: "Mais frequentes" };
const KINDS = { error: "Erro", crash: "Queda" };
/** O que dá para fazer com um problema em cada situação. */
const ACTIONS: Record<IssueStatus, Array<{ status: IssueStatus; label: string }>> = {
  open: [{ status: "resolved", label: "Resolver" }, { status: "ignored", label: "Ignorar" }],
  resolved: [{ status: "open", label: "Reabrir" }],
  ignored: [{ status: "open", label: "Voltar a acompanhar" }],
};

const setStatus = (ids: string[], status: IssueStatus) => api("POST", "/api/issues/status", { ids, status });

/** Problemas agrupados. Com `target`, só os de um app. */
export function IssuesPage({ machines, target, version, onError }: { machines: MachineInfo[]; target?: LogTarget; version: number; onError: (message: string) => void }): ReactNode {
  const [view, setView] = useState<IssueStatus>("open");
  const [sort, setSort] = useState<keyof typeof SORTS>("recent");
  const [app, setApp] = useState("");
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const { data, problem } = useApi<IssueInfo[]>(`/api/issues?status=${view}`, version);

  const mine = (data ?? []).filter((i) => !target || targetId(i) === targetId(target));
  const apps = [...new Set(mine.map((i) => i.key))].sort();
  const issues = mine.filter((i) => !app || i.key === app).sort((a, b) => (sort === "count" ? b.count - a.count : b.lastSeenAt - a.lastSeenAt));
  const chosen = issues.filter((i) => picked.has(i.id)).map((i) => i.id);
  const toggle = (ids: string[], on: boolean) => setPicked((old) => new Set(on ? [...old, ...ids] : [...old].filter((id) => !ids.includes(id))));
  const nameOf = new Map(machines.map((m) => [m.id, m.name]));
  const apply = (status: IssueStatus) => () => setStatus(chosen, status).then(() => setPicked(new Set()), (e: Error) => onError(e.message));

  return (
    <>
      {!target && <header className="page-head"><h1>Problemas</h1></header>}
      <div className="issues-layout">
        <section className="panel">
          <div className="toolbar">
            <input type="checkbox" aria-label="Escolher todos" disabled={!issues.length} checked={issues.length > 0 && chosen.length === issues.length} onChange={(e) => toggle(issues.map((i) => i.id), e.target.checked)} />
            {ACTIONS[view].map(({ status, label }) => <button key={status} type="button" disabled={!chosen.length} onClick={apply(status)}>{label}</button>)}
            <select aria-label="Situação" value={view} onChange={(e) => { setView(e.target.value as IssueStatus); setPicked(new Set()); }}>
              {Object.entries(VIEWS).map(([id, { label }]) => <option key={id} value={id}>{label}</option>)}
            </select>
            {!target && apps.length > 0 && (
              <select aria-label="App" value={app} onChange={(e) => setApp(e.target.value)}>
                <option value="">Todos os apps</option>
                {apps.map((key) => <option key={key}>{key}</option>)}
              </select>
            )}
            <select aria-label="Ordem" value={sort} onChange={(e) => setSort(e.target.value as keyof typeof SORTS)}>
              {Object.entries(SORTS).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
            </select>
          </div>
          {problem && <p className="problem">{problem}</p>}
          {data && !issues.length && <p className="muted">{VIEWS[view].empty}</p>}
          <ul className="issues">
            {issues.map((issue) => (
              <li key={issue.id}>
                <input type="checkbox" aria-label={`Escolher ${issue.title}`} checked={picked.has(issue.id)} onChange={(e) => toggle([issue.id], e.target.checked)} />
                <span className="tag" data-kind={issue.kind}>{KINDS[issue.kind]}</span>
                <div className="issue-text">
                  <a href={issuePath(issue.id)}>{issue.title}</a>
                  <p className="muted">{ago(issue.lastSeenAt)}{!target && `, em ${issue.key} (${nameOf.get(issue.machineId) ?? "?"})`}</p>
                  {issue.source && <p className="muted source">{issue.source}</p>}
                </div>
                <ErrorBars points={issue.hours} />
                <strong title="Vezes que aconteceu">{count(issue.count)}</strong>
              </li>
            ))}
          </ul>
        </section>
        <section className="panel">
          <h2>Últimas 24 horas</h2>
          <ErrorBars points={sum(issues)} />
          <dl className="numbers">
            <div><dt>Problemas</dt><dd>{count(issues.length)}</dd></div>
            <div><dt>Ocorrências</dt><dd>{count(issues.reduce((n, i) => n + i.hours.reduce((m, h) => m + h.errors, 0), 0))}</dd></div>
          </dl>
        </section>
      </div>
    </>
  );
}

function sum(issues: IssueInfo[]): HourPoint[] {
  const hours = new Map<number, number>();
  for (const { at, errors } of issues.flatMap((i) => i.hours)) hours.set(at, (hours.get(at) ?? 0) + errors);
  return [...hours].map(([at, errors]) => ({ at, errors }));
}

export function IssuePage({ id, machines, version, onError }: { id: string; machines: MachineInfo[]; version: number; onError: (message: string) => void }): ReactNode {
  const { data: issue, problem } = useApi<IssueDetail>(`/api/issues/${encodeURIComponent(id)}`, version);
  if (!issue) return <p className="panel muted">{problem ?? "Carregando…"}</p>;
  const machine = machines.find((m) => m.id === issue.machineId);
  return (
    <>
      <a href="#/issues">Todos os problemas</a>
      <header className="page-head issue-head">
        <span className="tag" data-kind={issue.kind}>{KINDS[issue.kind]}</span>
        <h1>{issue.title}</h1>
        <div className="buttons">
          {ACTIONS[issue.status].map(({ status, label }) => <button key={status} type="button" onClick={() => setStatus([issue.id], status).catch((e: Error) => onError(e.message))}>{label}</button>)}
        </div>
      </header>
      <section className="panel">
        <dl className="facts">
          <div><dt>Situação</dt><dd>{VIEWS[issue.status].label}</dd></div>
          <div><dt>App</dt><dd><a href={appPath(issue.machineId, issue.key)}>{issue.key}</a></dd></div>
          {machine && <div><dt>Servidor</dt><dd>{machine.name}</dd></div>}
          <div><dt>Aconteceu</dt><dd>{plural(issue.count, "vez", "vezes")}</dd></div>
          <div><dt>Primeira vez</dt><dd>{dateTime(issue.firstSeenAt)}</dd></div>
          <div><dt>Última vez</dt><dd>{dateTime(issue.lastSeenAt)}</dd></div>
          {issue.source && <div><dt>Onde</dt><dd>{issue.source}</dd></div>}
        </dl>
        <ErrorBars points={issue.hours} />
      </section>
      {issue.stack && <section className="panel"><h2>Pilha de chamadas</h2><pre className="code">{issue.stack}</pre></section>}
      {issue.before && <section className="panel"><h2>Log antes do erro</h2><pre className="code">{issue.before}</pre></section>}
      <p><a href={appPath(issue.machineId, issue.key, "logs")}>Ver os logs do app</a></p>
    </>
  );
}

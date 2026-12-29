import type { ReactNode } from "react";
import type { IssueDetail } from "@web/api.ts";
import { CodeText, OpenCode } from "@/components/CodeText.tsx";
import { ErrorBars } from "@/charts/ErrorBars.tsx";
import { Facts } from "@/components/Facts.tsx";
import { PageHead } from "@/components/PageHead.tsx";
import { Panel, Waiting } from "@/components/Panel.tsx";
import { canDo } from "@/lib/access.ts";
import { dateTime, plural } from "@/lib/format.ts";
import { appPath } from "@/lib/route.ts";
import { useApi } from "@/lib/useApi.ts";
import { usePanel } from "@/live/PanelContext.ts";
import { ACTIONS, KINDS, setStatus, VIEWS } from "./issues.ts";

export function IssuePage({ id }: { id: string }): ReactNode {
  const { machines, issuesVersion, fail } = usePanel();
  const { data: issue, problem } = useApi<IssueDetail>(`/api/issues/${encodeURIComponent(id)}`, issuesVersion);
  if (!issue) return <Panel><Waiting problem={problem} /></Panel>;
  return (
    <>
      <PageHead trail={[{ label: "Problemas", href: "#/issues" }]} title={issue.title} note={<><span className="tag" data-kind={issue.kind}>{KINDS[issue.kind]}</span>{VIEWS[issue.status].label}</>}>
        <OpenCode text={issue.stack || issue.source || ""} target={issue} />
        {machines.some((m) => m.id === issue.machineId && canDo(m, "operate", issue.key)) && ACTIONS[issue.status].map(({ status, label }) => <button key={status} type="button" onClick={() => setStatus([issue.id], status).catch((e: Error) => fail(e.message))}>{label}</button>)}
      </PageHead>
      <div className="two">
        <Panel title="Resumo" tools={<a href={appPath(issue.machineId, issue.key, "logs")}>Ver os logs do app</a>}>
          <Facts items={[
            ["App", <a href={appPath(issue.machineId, issue.key)}>{issue.key}</a>],
            ["Servidor", machines.find((m) => m.id === issue.machineId)?.name],
            ["Aconteceu", plural(issue.count, "vez", "vezes")],
            ["Primeira vez", dateTime(issue.firstSeenAt)],
            ["Última vez", dateTime(issue.lastSeenAt)],
            ["Onde", issue.source && <code><CodeText text={issue.source} target={issue} /></code>],
          ]} />
        </Panel>
        <Panel title="Últimas 24 horas"><ErrorBars points={issue.hours} axis /></Panel>
      </div>
      {issue.stack && <Panel title="Pilha de chamadas"><pre className="code"><CodeText text={issue.stack} target={issue} /></pre></Panel>}
      {issue.before && <Panel title="Log antes do erro"><pre className="code"><CodeText text={issue.before} target={issue} /></pre></Panel>}
    </>
  );
}

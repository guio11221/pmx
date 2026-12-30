import type { ReactNode } from "react";
import type { LogTarget } from "@web/api.ts";
import { ActivityTable } from "@/components/ActivityTable.tsx";
import { AppActions } from "@/components/AppActions.tsx";
import { AppSettingsForm } from "@/components/AppSettingsForm.tsx";
import { EventTable } from "@/components/EventTable.tsx";
import { OffNotice } from "@/components/OffNotice.tsx";
import { Menu } from "@/components/Menu.tsx";
import { PageHead } from "@/components/PageHead.tsx";
import { Empty, Panel, Section } from "@/components/Panel.tsx";
import { ProcessList } from "@/components/ProcessList.tsx";
import { Status } from "@/components/Status.tsx";
import { canDo } from "@/lib/access.ts";
import { splitKey } from "@/lib/format.ts";
import { APP_PAGES, appPath, projectPath, serverPath, type AppPage as Tab } from "@/lib/route.ts";
import { targetId } from "@/lib/target.ts";
import { issuesOf, usePanel } from "@/live/PanelContext.ts";
import { useAppControls } from "@/live/useAppControls.ts";
import type { LogEntry } from "@/live/useLive.ts";
import { IssueList } from "@/pages/issues/IssueList.tsx";
import { LogExplorer } from "@/pages/logs/LogExplorer.tsx";
import { ActionsTab } from "./ActionsTab.tsx";
import { AppDashboard } from "./AppDashboard.tsx";

const TABS: Record<Tab, string> = { dashboard: "Painel", issues: "Problemas", logs: "Logs", actions: "Ações", processes: "Processos", settings: "Configurar", events: "Eventos" };

/** Um app só, com uma aba para cada assunto. */
export function AppPage({ target, tab, log, targets }: { target: LogTarget; tab: Tab; log: LogEntry[]; targets: LogTarget[] }): ReactNode {
  const { machines, issues, busy } = usePanel();
  const { menu } = useAppControls();
  const id = targetId(target);
  const machine = machines.find((m) => m.id === target.machineId);
  const app = machine?.apps.find((a) => a.key === target.key);
  const own = issuesOf(issues, target).length;
  const { project, name } = splitKey(target.key);
  return (
    <>
      <PageHead trail={[{ label: "Projetos", href: "/projects" }, { label: project, href: projectPath(target.machineId, project) }]} title={name} state={app && <Status app={app} busy={busy.get(id)} />} note={machine && <>App do projeto {project}, no servidor <a href={serverPath(machine.id)}>{machine.name}</a></>}>
        {machine && app && <><AppActions machine={machine} app={app} /><Menu label="Mais ações" items={menu({ machine, app }).filter((item) => item && /^(Sincronizar|Zerar|Limpar|Abrir terminal)/.test(item.label))} /></>}
      </PageHead>
      <nav className="tabs" aria-label={`Telas de ${name}`}>
        {APP_PAGES.filter((page) => page !== "settings" || !machine || canDo(machine, "manage", target.key)).map((page) => (
          <a key={page} href={appPath(target.machineId, target.key, page)} aria-current={tab === page ? "page" : undefined}>{TABS[page]}{page === "issues" && own > 0 && <span className="badge">{own}</span>}</a>
        ))}
      </nav>
      {machine && app?.off && <OffNotice machines={[machine]} />}
      {content()}
    </>
  );

  function content(): ReactNode {
    // Os problemas ficam no banco, e aparecem mesmo com o servidor desconectado.
    if (tab === "issues") return <IssueList key={id} target={target} />;
    if (!machine || !app) return <Panel><Empty>Este app não existe mais. <a href="/projects">Ver os projetos</a></Empty></Panel>;
    if (tab === "logs") return <LogExplorer key={id} log={log} targets={targets} online={!app.off} />;
    if (tab === "actions") return <ActionsTab key={id} machine={machine} app={app} />;
    if (tab === "processes") return <Panel flush><ProcessList machine={machine} app={app} /></Panel>;
    if (tab === "settings") return <Section title="Configurações" note="Vale para este app, neste servidor. O comando, a pasta e as variáveis só mudam na própria máquina."><AppSettingsForm key={id} machine={machine} app={app} /></Section>;
    if (tab === "events") return <><Panel title="O que aconteceu" flush><EventTable target={target} /></Panel><Panel title="Feito pelo painel" flush><ActivityTable target={target} /></Panel></>;
    return <AppDashboard key={id} machine={machine} app={app} />;
  }
}

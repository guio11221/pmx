import { useEffect, useMemo, useState, type ReactNode } from "react";
import type { IssueInfo, LogTarget, UserInfo } from "@web/api.ts";
import { Dialog } from "@/components/Dialog.tsx";
import { Icon } from "@/components/Icon.tsx";
import { api } from "@/lib/api.ts";
import { statusOf } from "@/lib/appStatus.ts";
import { useRoute } from "@/lib/route.ts";
import { placedApps } from "@/lib/target.ts";
import { useApi } from "@/lib/useApi.ts";
import { PanelContext, type PanelState } from "@/live/PanelContext.ts";
import { useLive } from "@/live/useLive.ts";
import { AccountPage } from "@/pages/account/AccountPage.tsx";
import { AlertsPage } from "@/pages/alerts/AlertsPage.tsx";
import { AppPage } from "@/pages/app/AppPage.tsx";
import { AppsPage } from "@/pages/apps/AppsPage.tsx";
import { EventsPage } from "@/pages/events/EventsPage.tsx";
import { IssuePage } from "@/pages/issues/IssuePage.tsx";
import { IssuesPage } from "@/pages/issues/IssuesPage.tsx";
import { LogsPage } from "@/pages/logs/LogsPage.tsx";
import { useChosenLogs } from "@/pages/logs/useChosenLogs.ts";
import { OverviewPage } from "@/pages/overview/OverviewPage.tsx";
import { ConnectSteps } from "@/pages/servers/ConnectSteps.tsx";
import { ServersPage } from "@/pages/servers/ServersPage.tsx";
import { WelcomeGate } from "@/pages/servers/WelcomeGate.tsx";
import { CommandPalette } from "./CommandPalette.tsx";
import { Sidebar } from "./Sidebar.tsx";
import { Topbar } from "./Topbar.tsx";

const FAILURE_MS = 8000;
const NO_LOGS: LogTarget[] = [];
const NO_ISSUES: IssueInfo[] = [];

type Overlay = "menu" | "search" | "connect";

/** Tudo o que aparece depois do login: a conexão ao vivo, a moldura e a tela aberta. */
export function ControlPanel({ user, onSignedOut }: { user: UserInfo; onSignedOut: () => void }): ReactNode {
  const route = useRoute();
  const logs = useChosenLogs();
  const [overlay, setOverlay] = useState<Overlay>();
  const [failure, setFailure] = useState("");
  const appRoute = route.page === "app" ? route : undefined;
  const targets = useMemo(
    () => (route.page === "logs" ? logs.chosen : appRoute?.tab === "logs" ? [{ machineId: appRoute.machineId, key: appRoute.key }] : NO_LOGS),
    [route.page, logs.chosen, appRoute?.tab, appRoute?.machineId, appRoute?.key],
  );
  const { machines, connected, issuesVersion, log, busy, act, run } = useLive(targets, onSignedOut);
  const issues = useApi<IssueInfo[]>("/api/issues?status=open", issuesVersion).data ?? NO_ISSUES;
  const bad = machines ? placedApps(machines).filter(({ app }) => statusOf(app).kind === "bad").length : 0;

  logs.useDefaults(machines);
  useEffect(() => {
    if (!failure) return;
    const timer = setTimeout(setFailure, FAILURE_MS, "");
    return () => clearTimeout(timer);
  }, [failure]);
  useEffect(() => {
    scrollTo(0, 0);
    setOverlay((old) => (old === "menu" ? undefined : old));
  }, [route.page, appRoute?.machineId, appRoute?.key, appRoute?.tab]);
  // Visível mesmo com a aba em segundo plano.
  useEffect(() => {
    document.title = bad ? `(${bad}) com problema · PMX` : "PMX";
  }, [bad]);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== "k") return;
      event.preventDefault();
      setOverlay((old) => (old === "search" ? undefined : old === "connect" ? old : "search"));
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, []);

  if (!machines) return connected ? null : <main className="sign-in"><p className="problem">Sem conexão com o painel. Tentando de novo…</p></main>;

  const close = () => setOverlay(undefined);
  const signOut = () => void api("POST", "/api/logout").then(onSignedOut, (e: Error) => setFailure(e.message));
  const state: PanelState = {
    user, machines, issues, issuesVersion, busy, run, fail: setFailure,
    // Uma ação que deu certo não apaga a falha de outra, feita quase junto.
    act: (machineId, method, keys) => void act(machineId, method, keys).then((errors) => errors.length && setFailure(errors.join("\n"))),
  };
  return (
    <PanelContext value={state}>
      <div className={connected ? "shell" : "shell offline"}>
        <Sidebar route={route} open={overlay === "menu"} onClose={close} />
        <div className="stage">
          <Topbar route={route} onMenu={() => setOverlay("menu")} onSearch={() => setOverlay("search")} onConnect={() => setOverlay("connect")} />
          <main>
            {!connected && <p className="problem" role="status">Sem conexão com o painel. Os dados podem estar desatualizados. Tentando de novo…</p>}
            {content()}
          </main>
        </div>
        {failure && (
          <div className="toast" role="alert">
            <p>{failure}</p>
            <button type="button" className="icon-button" aria-label="Fechar aviso" onClick={() => setFailure("")}><Icon name="close" /></button>
          </div>
        )}
        {overlay === "search" && <CommandPalette onClose={close} />}
        {overlay === "connect" && <Dialog title="Conectar servidor" onClose={close}><ConnectSteps onDone={() => { close(); location.hash = "#/servers"; }} /></Dialog>}
      </div>
    </PanelContext>
  );

  function content(): ReactNode {
    switch (route.page) {
      case "overview":
      case "servers": return <WelcomeGate>{route.page === "servers" ? <ServersPage /> : <OverviewPage />}</WelcomeGate>;
      case "apps": return <AppsPage />;
      case "issues": return <IssuesPage />;
      case "issue": return <IssuePage id={route.id} />;
      case "logs": return <LogsPage targets={targets} log={log} onChange={logs.choose} />;
      case "events": return <EventsPage />;
      case "alerts": return <AlertsPage />;
      case "account": return <AccountPage onSignOut={signOut} />;
      case "app": return <AppPage target={route} tab={route.tab} log={log} targets={targets} />;
    }
  }
}

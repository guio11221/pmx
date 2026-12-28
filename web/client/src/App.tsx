import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import type { LinkAction } from "../../../src/shared/link.ts";
import type { IssueInfo, LogTarget, MachineInfo, SessionInfo, UserInfo } from "../../shared/api.ts";
import { Account } from "./Account.tsx";
import { AlertsPage } from "./AlertsPage.tsx";
import { api, useApi } from "./api.ts";
import { AppDashboard } from "./AppDashboard.tsx";
import { AppsPage } from "./AppsPage.tsx";
import { ConnectSteps } from "./Connect.tsx";
import { Dialog } from "./Dialog.tsx";
import { EventsPage } from "./EventsPage.tsx";
import { statusOf } from "./format.ts";
import { Icon, type IconName } from "./Icon.tsx";
import { IssuePage, IssuesPage } from "./IssuesPage.tsx";
import { Logo } from "./Logo.tsx";
import { LogsPage } from "./LogsPage.tsx";
import { LogView } from "./LogView.tsx";
import { appPath, useRoute, type AppPage, type GlobalPage, type Route } from "./route.ts";
import { ServersPage } from "./ServersPage.tsx";
import { SignIn } from "./SignIn.tsx";
import { AppActions, Status } from "./Status.tsx";
import { targetId, useLive } from "./useLive.ts";

const ERROR_MS = 8000;
const LAST_APP = "pmx-last-app";
/** Logs já escolhidos ao abrir a tela pela primeira vez. */
const INITIAL_LOGS = 5;
const NO_LOGS: LogTarget[] = [];

const GLOBAL_MENU: Array<[GlobalPage, IconName, string]> = [
  ["servers", "servers", "Servidores"],
  ["apps", "apps", "Apps"],
  ["issues", "issues", "Problemas"],
  ["logs", "logs", "Logs"],
  ["events", "events", "Eventos"],
  ["alerts", "alerts", "Avisos"],
];
const APP_MENU: Array<[AppPage, IconName, string]> = [
  ["dashboard", "dashboard", "Painel"],
  ["issues", "issues", "Problemas"],
  ["logs", "logs", "Logs"],
  ["events", "events", "Eventos"],
];

export function App(): ReactNode {
  const [session, setSession] = useState<SessionInfo>();
  const [problem, setProblem] = useState("");
  const load = useCallback(() => {
    setProblem("");
    api<SessionInfo>("GET", "/api/session").then(setSession, (e: Error) => setProblem(e.message));
  }, []);
  useEffect(load, [load]);

  if (problem) return <main className="sign-in"><p className="problem">{problem}</p><button type="button" onClick={load}>Tentar de novo</button></main>;
  if (!session) return null;
  if (!session.user) return <SignIn setup={session.setup} onDone={setSession} />;
  return <Panel user={session.user} onSignedOut={() => setSession({ setup: false })} />;
}

function Panel({ user, onSignedOut }: { user: UserInfo; onSignedOut: () => void }): ReactNode {
  const route = useRoute();
  const [chosenLogs, setChosenLogs] = useState<LogTarget[]>();
  const [connecting, setConnecting] = useState(false);
  const [failure, setFailure] = useState("");
  const [initialLogs, setInitialLogs] = useState(NO_LOGS);
  const logs = chosenLogs ?? initialLogs;
  const appRoute = route.page === "app" ? route : undefined;
  const targets = useMemo(
    () => (route.page === "logs" ? logs : appRoute?.tab === "logs" ? [{ machineId: appRoute.machineId, key: appRoute.key }] : NO_LOGS),
    [route.page, logs, appRoute?.tab, appRoute?.machineId, appRoute?.key],
  );
  const { machines, connected, issuesVersion, log, busy, act } = useLive(targets, onSignedOut);
  const issues = useApi<IssueInfo[]>("/api/issues?status=open", issuesVersion).data ?? [];

  useEffect(() => {
    if (!machines || initialLogs.length) return;
    const all = machines.flatMap((m) => m.apps.map(({ key }) => ({ machineId: m.id, key })));
    if (all.length) setInitialLogs(all.slice(0, INITIAL_LOGS));
  }, [machines, initialLogs]);
  useEffect(() => {
    if (!failure) return;
    const timer = setTimeout(setFailure, ERROR_MS, "");
    return () => clearTimeout(timer);
  }, [failure]);
  useEffect(() => void scrollTo(0, 0), [route.page, appRoute?.machineId, appRoute?.key, appRoute?.tab]);

  const onAct = (machineId: string, method: LinkAction, keys: string[]) => {
    void act(machineId, method, keys).then((errors) => setFailure(errors.join("\n")));
  };
  const signOut = () => void api("POST", "/api/logout").then(onSignedOut, (e: Error) => setFailure(e.message));
  if (!machines) return connected ? null : <main className="sign-in"><p className="problem">Sem conexão com o painel. Tentando de novo…</p></main>;

  const notice = connected ? failure : "Sem conexão com o painel. Tentando de novo…";
  return (
    <div className={connected ? "shell" : "shell offline"}>
      <Top machines={machines} user={user} onConnect={() => setConnecting(true)} />
      <Menu route={route} machines={machines} issues={issues} />
      <main>
        {notice && <p className="problem" role="status">{notice}</p>}
        {content(machines)}
      </main>
      {connecting && <Dialog title="Conectar servidor" onClose={() => setConnecting(false)}><ConnectSteps machines={machines} onDone={() => { setConnecting(false); location.hash = "#/servers"; }} /></Dialog>}
    </div>
  );

  function content(machines: MachineInfo[]): ReactNode {
    switch (route.page) {
      case "servers": return <ServersPage machines={machines} issues={issues} busy={busy} onAct={onAct} />;
      case "apps": return <AppsPage machines={machines} busy={busy} issuesVersion={issuesVersion} />;
      case "issues": return <IssuesPage machines={machines} version={issuesVersion} onError={setFailure} />;
      case "issue": return <IssuePage id={route.id} machines={machines} version={issuesVersion} onError={setFailure} />;
      case "logs": return <LogsPage machines={machines} targets={logs} log={log} onChange={setChosenLogs} />;
      case "events": return <EventsPage machines={machines} />;
      case "alerts": return <AlertsPage />;
      case "account": return <Account user={user} onSignOut={signOut} />;
      case "app": return appContent(machines, route);
    }
  }

  function appContent(machines: MachineInfo[], { machineId, key, tab }: Route & { page: "app" }): ReactNode {
    const machine = machines.find((m) => m.id === machineId);
    const app = machine?.apps.find((a) => a.key === key);
    const target = { machineId, key };
    const working = busy.get(targetId(target));
    return (
      <>
        <header className="page-head">
          <h1>{key}</h1>
          {app && <Status app={app} busy={working} />}
          {machine && <span className="muted">{machine.name}</span>}
          {app && <div className="buttons"><AppActions machineId={machineId} app={app} busy={working} onAct={onAct} /></div>}
        </header>
        {/* Os problemas ficam no banco, e aparecem mesmo com o servidor desconectado. */}
        {tab === "issues" ? <IssuesPage key={targetId(target)} machines={machines} target={target} version={issuesVersion} onError={setFailure} />
          : !machine || !app ? <p className="panel muted">{machine && !machine.online ? "O servidor está desconectado. O app volta a aparecer quando ele se conectar." : "Este app não existe mais."} <a href="#/servers">Ver servidores</a></p>
          : tab === "dashboard" ? <AppDashboard key={targetId(target)} machines={machines} machine={machine} app={app} issues={issues} issuesVersion={issuesVersion} busy={busy} onAct={onAct} />
          : tab === "logs" ? <LogView key={targetId(target)} log={log} online={machine.online} showApp={false} />
          : <EventsPage machines={[machine]} appKey={key} />}
      </>
    );
  }
}

function Top({ machines, user, onConnect }: { machines: MachineInfo[]; user: UserInfo; onConnect: () => void }): ReactNode {
  const apps = machines.flatMap((m) => m.apps);
  const bad = apps.filter((a) => statusOf(a).kind === "bad").length;
  // Visível mesmo com a aba em segundo plano.
  useEffect(() => {
    document.title = bad ? `(${bad}) com problema · PMX` : "PMX";
  }, [bad]);
  return (
    <header className="top">
      <a href="#/servers" className="home"><Logo /></a>
      {apps.length > 0 && <p className="muted">{apps.filter((a) => a.status === "online").length} de {apps.length} apps rodando</p>}
      {machines.length > 0 && <button type="button" className="primary" onClick={onConnect}><Icon name="plus" />Conectar</button>}
      <a href="#/account" className="user">{user.name}</a>
    </header>
  );
}

function Menu({ route, machines, issues }: { route: Route; machines: MachineInfo[]; issues: IssueInfo[] }): ReactNode {
  const apps = machines.flatMap((machine) => machine.apps.map((app) => ({ machine, app })));
  const openId = route.page === "app" ? targetId(route) : undefined;
  useEffect(() => {
    if (openId) localStorage.setItem(LAST_APP, openId);
  }, [openId]);
  const wanted = openId ?? localStorage.getItem(LAST_APP);
  const selected = apps.find(({ machine, app }) => targetId({ machineId: machine.id, key: app.key }) === wanted) ?? apps[0];
  const tab = route.page === "app" ? route.tab : "dashboard";
  const current = route.page === "issue" ? "issues" : route.page;
  const own = selected ? issues.filter((i) => i.machineId === selected.machine.id && i.key === selected.app.key).length : 0;
  return (
    <nav className="menu" aria-label="Menu">
      <p className="menu-title">Geral</p>
      <ul>
        {GLOBAL_MENU.map(([page, icon, label]) => (
          <li key={page}><a href={`#/${page}`} aria-current={current === page ? "page" : undefined}><Icon name={icon} />{label}{page === "issues" && issues.length > 0 && <span className="badge">{issues.length}</span>}</a></li>
        ))}
      </ul>
      {selected && (
        <>
          <p className="menu-title">App</p>
          <select aria-label="App escolhido" value={appPath(selected.machine.id, selected.app.key)} onChange={(e) => (location.hash = e.target.value.replace(/dashboard$/, tab))}>
            {apps.map(({ machine, app }) => <option key={targetId({ machineId: machine.id, key: app.key })} value={appPath(machine.id, app.key)}>{app.key}{machines.length > 1 ? ` (${machine.name})` : ""}</option>)}
          </select>
          <ul>
            {APP_MENU.map(([page, icon, label]) => (
              <li key={page}><a href={appPath(selected.machine.id, selected.app.key, page)} aria-current={openId && tab === page ? "page" : undefined}><Icon name={icon} />{label}{page === "issues" && own > 0 && <span className="badge">{own}</span>}</a></li>
            ))}
          </ul>
        </>
      )}
    </nav>
  );
}

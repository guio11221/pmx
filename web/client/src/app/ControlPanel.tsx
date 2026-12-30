import { lazy, Suspense, useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import type { LinkAction } from "@pmx/link.ts";
import { TERMINAL_LOCKED, type IssueInfo, type LogTarget, type MachineInfo, type PageMessage, type UserInfo } from "@web/api.ts";
import { Dialog } from "@/components/Dialog.tsx";
import { Icon } from "@/components/Icon.tsx";
import { PageHead } from "@/components/PageHead.tsx";
import { Empty, Panel } from "@/components/Panel.tsx";
import { UnlockDialog } from "@/components/UnlockDialog.tsx";
import { hasWholeServer } from "@/lib/access.ts";
import { api } from "@/lib/api.ts";
import { statusOf } from "@/lib/appStatus.ts";
import type { AskDatabase } from "@/lib/databases.ts";
import type { AskFile } from "@/lib/files.ts";
import { clearFiles } from "@/lib/openFiles.ts";
import type { AskProject } from "@/lib/projects.ts";
import type { PlacedRepo } from "@/lib/repos.ts";
import { useRoute, openPage } from "@/lib/route.ts";
import { plural, splitKey } from "@/lib/format.ts";
import { isInProject, placedApps, targetId, targetOf } from "@/lib/target.ts";
import { useApi } from "@/lib/useApi.ts";
import { useMedia } from "@/lib/useMedia.ts";
import { LOCKED, PanelContext, type InspectorTab, type PanelState, type Question } from "@/live/PanelContext.ts";
import { useLive } from "@/live/useLive.ts";
import { AccountPage } from "@/pages/account/AccountPage.tsx";
import { AlertsPage } from "@/pages/alerts/AlertsPage.tsx";
import { AppPage } from "@/pages/app/AppPage.tsx";
import { DatabasePage } from "@/pages/databases/DatabasePage.tsx";
import { DatabasesPage } from "@/pages/databases/DatabasesPage.tsx";
import { EventsPage } from "@/pages/events/EventsPage.tsx";
import { Inspector } from "@/pages/inspector/Inspector.tsx";
import { IssuePage } from "@/pages/issues/IssuePage.tsx";
import { IssuesPage } from "@/pages/issues/IssuesPage.tsx";
import { LogsPage } from "@/pages/logs/LogsPage.tsx";
import { NewProjectDialog } from "@/pages/project/NewProjectDialog.tsx";
import { ProjectsPage } from "@/pages/projects/ProjectsPage.tsx";
import { ProjectPage } from "@/pages/project/ProjectPage.tsx";
import { OverviewPage } from "@/pages/overview/OverviewPage.tsx";
import { ConnectSteps } from "@/pages/servers/ConnectSteps.tsx";
import { ServerPage } from "@/pages/servers/ServerPage.tsx";
import { ServersPage } from "@/pages/servers/ServersPage.tsx";
import { TerminalCenter } from "@/pages/terminal/TerminalCenter.ts";
import { TerminalDock } from "@/pages/terminal/TerminalDock.tsx";
import { TeamPage } from "@/pages/team/TeamPage.tsx";
import { TerminalPage } from "@/pages/terminal/TerminalPage.tsx";
import { SyncDialog } from "@/pages/sync/SyncDialog.tsx";
import { WelcomeGate } from "@/pages/servers/WelcomeGate.tsx";
import { CommandPalette } from "./CommandPalette.tsx";
import { Sidebar } from "./Sidebar.tsx";
import { Topbar } from "./Topbar.tsx";

/** Só é baixada por quem abre os arquivos. */
const FilesPage = lazy(() => import("@/pages/files/FilesPage.tsx").then((m) => ({ default: m.FilesPage })));
/** A página é lida do disco e já vem nova, mas o processo do painel só muda quando reinicia. */
const OLD_PANEL = "O painel foi atualizado, mas ainda não reiniciou, e por isso não conhece este pedido. Reinicie o painel no servidor e recarregue esta página.";
const FAILURE_MS = 8000;
const NOTICE_MS = 3500;
const DONE: Record<LinkAction, string> = { start: "Iniciado", stop: "Parado", restart: "Reiniciado" };
const NO_ISSUES: IssueInfo[] = [];

type Overlay = "menu" | "search" | "connect";

/** Tudo o que aparece depois do login: a conexão ao vivo, a moldura e a tela aberta. */
export function ControlPanel({ user, onSignedOut }: { user: UserInfo; onSignedOut: () => void }): ReactNode {
  const route = useRoute();
  const wide = useMedia("(min-width: 861px)");
  const [overlay, setOverlay] = useState<Overlay>();
  const [failure, setFailure] = useState("");
  const [notice, setNotice] = useState("");
  const [activityVersion, setActivityVersion] = useState(0);
  const [inspected, setInspected] = useState<{ target: LogTarget; tab: InspectorTab }>();
  const [syncing, setSyncing] = useState<{ placed: PlacedRepo; branches: boolean }>();
  const [creating, setCreating] = useState<{ machineId?: string }>();
  const [question, setQuestion] = useState<Question & { answer: (yes: boolean) => void }>();
  const appRoute = route.page === "app" ? route : undefined;
  const tab = "tab" in route ? route.tab : undefined;
  const place = route.page === "project" ? `${route.machineId} ${route.project}` : route.page === "server" || route.page === "databases" ? route.id : undefined;
  /** O log aberto: o de tudo, o de um projeto ou o de um app. */
  const follow = (all: MachineInfo[]): LogTarget[] => {
    if (inspected?.tab === "logs") return [inspected.target];
    if (route.page === "logs") return placedApps(all).map(targetOf);
    if (route.page === "project" && route.tab === "logs") return placedApps(all).map(targetOf).filter((t) => t.machineId === route.machineId && isInProject(t.key, route.project));
    return appRoute?.tab === "logs" ? [appRoute] : [];
  };
  const { machines, connected, issuesVersion, log, targets, busy, act, run, manage, repo, tell, ask, listen } = useLive(follow, onSignedOut);
  const [unlock, setUnlock] = useState<{ done: (unlocked: boolean) => void }>();
  const unlocking = useRef<Promise<boolean>>(undefined);
  const askUnlocked = useCallback(async (message: (id: string) => PageMessage) => {
    while (true) {
      const { errors: [error], output } = await ask(message);
      if (!error) return output === undefined ? undefined : JSON.parse(output);
      if (error !== TERMINAL_LOCKED) throw new Error(error);
      // Vários pedidos ao mesmo tempo esperam a mesma senha.
      unlocking.current ??= new Promise((resolve) => setUnlock({ done: (unlocked) => { unlocking.current = undefined; setUnlock(undefined); resolve(unlocked); } }));
      if (!(await unlocking.current)) throw new Error(LOCKED);
    }
  }, [ask]);
  const askFile = useCallback((machineId, request) => askUnlocked((id) => ({ type: "files", id, machineId, request })), [askUnlocked]) as AskFile;
  const askProject: AskProject = useCallback((machineId, request) => askUnlocked((id) => ({ type: "project", id, machineId, request })), [askUnlocked]);
  const askDatabase = useCallback((machineId, request) => askUnlocked((id) => ({ type: "database", id, machineId, request })), [askUnlocked]) as AskDatabase;
  const [docked, setDocked] = useState(false);
  const [terminals] = useState(() => new TerminalCenter({ tell, ask, listen }));
  const issues = useApi<IssueInfo[]>("/api/issues?status=open", issuesVersion).data ?? NO_ISSUES;
  const bad = machines ? placedApps(machines).filter(({ app }) => statusOf(app).kind === "bad").length : 0;

  useEffect(() => terminals.connect(), [terminals]);
  useEffect(() => terminals.sync(machines ?? [], connected), [terminals, machines, connected]);
  useEffect(() => {
    if (!failure) return;
    const timer = setTimeout(setFailure, FAILURE_MS, "");
    return () => clearTimeout(timer);
  }, [failure]);
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(setNotice, NOTICE_MS, "");
    return () => clearTimeout(timer);
  }, [notice]);
  useEffect(() => {
    setInspected(undefined);
    scrollTo(0, 0);
    setOverlay((old) => (old === "menu" ? undefined : old));
  }, [route.page, place, appRoute?.machineId, appRoute?.key, tab]);
  // Visível mesmo com a aba em segundo plano.
  useEffect(() => {
    document.title = bad ? `(${bad}) com problema · PMX` : "PMX";
  }, [bad]);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.shiftKey || event.key.toLowerCase() !== "k") return;
      event.preventDefault();
      setOverlay((old) => (old === "search" ? undefined : old === "connect" ? old : "search"));
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, []);

  const onTerminalPage = route.page === "terminal";
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      // Pela posição: a tecla à esquerda do 1 tem um símbolo diferente em cada teclado.
      if (!event.ctrlKey || event.altKey || event.shiftKey || event.code !== "Backquote") return;
      event.preventDefault();
      event.stopPropagation();
      if (event.repeat || onTerminalPage || document.querySelector("dialog[open]")) return;
      if (wide) setDocked((old) => !old);
      else openPage("/terminal");
    };
    addEventListener("keydown", onKey, true);
    return () => removeEventListener("keydown", onKey, true);
  }, [wide, onTerminalPage]);

  if (!machines) return connected ? null : <main className="sign-in"><p className="problem">Sem conexão com o painel. Tentando de novo…</p></main>;

  const close = () => setOverlay(undefined);
  const changed = () => setActivityVersion((n) => n + 1);
  const signOut = () => void api("POST", "/api/logout").then(() => { terminals.clear(); clearFiles(); onSignedOut(); }, (e: Error) => setFailure(e.message));
  const state: PanelState = {
    user, machines, issues, issuesVersion, activityVersion, busy, fail: setFailure, notify: setNotice,
    run: (...request) => run(...request).finally(changed),
    manage: (...request) => manage(...request).finally(changed),
    dismissRelease: (id) => void api("POST", `/api/releases/${id}/dismiss`).catch((e: Error) => setFailure(e.message)),
    askRepo: ({ machine, repo: { root } }, request) => repo(machine.id, root, request).then(({ errors, ...rest }) => ({ ...rest, errors: errors.map((e) => (e === "Pedido inválido." ? OLD_PANEL : e)) })).finally(changed),
    askFile,
    askDatabase,
    askProject: (...request) => askProject(...request).finally(changed),
    openNewProject: (machineId) => setCreating({ machineId }),
    openSync: (placed, branches = false) => setSyncing({ placed, branches }),
    openTerminal: (machineId, place) => {
      terminals.open(machineId, place);
      // Quem está nos arquivos continua vendo o que editava.
      if (wide && route.page === "files") setDocked(true);
      else openPage("/terminal");
    },
    openConnect: () => setOverlay("connect"),
    inspect: (target, tab = inspected?.tab ?? "summary") => setInspected({ target, tab }),
    confirm: (asked) => new Promise((resolve) => setQuestion({ ...asked, answer: (yes) => { setQuestion(undefined); resolve(yes); } })),
    // Uma ação que deu certo não apaga a falha de outra, feita quase junto.
    act: (machineId, method, keys) => void act(machineId, method, keys).then((errors) => {
      changed();
      if (errors.length) setFailure(errors.join("\n"));
      else setNotice(`${DONE[method]}: ${keys.length === 1 ? splitKey(keys[0]!).name : plural(keys.length, "app", "apps")}`);
    }),
  };
  terminals.askPaste = (lines) => state.confirm({ title: `Colar ${lines.length} linhas?`, text: `Neste terminal, cada linha roda assim que é colada. A primeira é: ${lines[0]!.trim().slice(0, 120)}`, button: "Colar e rodar" });
  return (
    <PanelContext value={state}>
      <div className={connected ? "shell" : "shell offline"} data-inspecting={inspected ? "" : undefined}>
        <Sidebar route={route} open={overlay === "menu"} onClose={close} />
        <div className="stage">
          <Topbar wide={wide} onMenu={() => setOverlay("menu")} onSearch={() => setOverlay("search")} onTerminal={wide && !onTerminalPage && hasWholeServer(machines) ? () => setDocked(!docked) : undefined} docked={docked} onSignOut={signOut} />
          <main>
            {!connected && <p className="problem" role="status">Sem conexão com o painel. Os dados podem estar desatualizados. Tentando de novo…</p>}
            {content()}
          </main>
          {docked && wide && !onTerminalPage && <TerminalDock center={terminals} onClose={() => setDocked(false)} />}
        </div>
        {inspected && <Inspector target={inspected.target} tab={inspected.tab} log={log} onClose={() => setInspected(undefined)} />}
        {notice && !failure && <div className="toast good" role="status"><Icon name="check" /><p>{notice}</p></div>}
        {syncing && <SyncDialog opened={syncing.placed} branches={syncing.branches} onClose={() => setSyncing(undefined)} />}
        {creating && <NewProjectDialog machineId={creating.machineId} onClose={() => setCreating(undefined)} />}
        {question && (
          <Dialog title={question.title} onClose={() => question.answer(false)}>
            <p className="question">{question.text}</p>
            <div className="buttons dialog-buttons">
              <button type="button" onClick={() => question.answer(false)}>Cancelar</button>
              <button type="button" className="danger solid" onClick={() => question.answer(true)}>{question.button}</button>
            </div>
          </Dialog>
        )}
        {unlock && <UnlockDialog onDone={unlock.done} />}
        {failure && (
          <div className="toast" role="alert">
            <p>{failure}</p>
            <button type="button" className="icon-button" aria-label="Fechar aviso" onClick={() => setFailure("")}><Icon name="close" /></button>
          </div>
        )}
        {overlay === "search" && <CommandPalette onClose={close} />}
        {overlay === "connect" && <Dialog title="Conectar servidor" onClose={close}><ConnectSteps onDone={() => { close(); openPage("/servers"); }} /></Dialog>}
      </div>
    </PanelContext>
  );

  function content(): ReactNode {
    switch (route.page) {
      case "overview": return <WelcomeGate><OverviewPage /></WelcomeGate>;
      case "projects": return <WelcomeGate><ProjectsPage opened={inspected && targetId(inspected.target)} /></WelcomeGate>;
      case "servers": return <WelcomeGate><ServersPage /></WelcomeGate>;
      case "server": return <ServerPage key={route.id} id={route.id} />;
      case "project": {
        const machine = machines!.find((m) => m.id === route.machineId);
        if (!machine) return <Missing />;
        return <ProjectPage key={place} machine={machine} project={route.project} tab={route.tab} log={log} targets={targets} opened={inspected && targetId(inspected.target)} />;
      }
      case "issues": return <IssuesPage />;
      case "issue": return <IssuePage id={route.id} />;
      case "logs": return <LogsPage targets={targets} log={log} />;
      case "events": return <EventsPage />;
      case "databases": return route.machineId && route.id ? <DatabasePage key={`${route.machineId} ${route.id}`} machineId={route.machineId} id={route.id} /> : <DatabasesPage />;
      case "files": return <Suspense><FilesPage machineId={route.machineId} folder={route.folder} file={route.file} at={route.at} /></Suspense>;
      case "terminal": return <TerminalPage center={terminals} />;
      case "alerts": return <AlertsPage />;
      case "team": return <TeamPage />;
      case "account": return <AccountPage />;
      case "missing": return <Missing />;
      case "app": return <AppPage target={route} tab={route.tab} log={log} targets={targets} />;
    }
  }
}

function Missing(): ReactNode {
  return (
    <>
      <PageHead title="Página não encontrada" />
      <Panel><Empty>Este endereço não leva a nenhuma tela do painel. <a href="/projects">Ver os projetos</a></Empty></Panel>
    </>
  );
}

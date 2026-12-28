import type { ReactNode } from "react";
import type { MachineInfo } from "@web/api.ts";
import { Icon } from "@/components/Icon.tsx";
import { statusOf, type Kind } from "@/lib/appStatus.ts";
import { splitKey } from "@/lib/format.ts";
import { appPath, projectPath, serverPath, type Route } from "@/lib/route.ts";
import { useSaved } from "@/lib/saved.ts";
import { placedApps, targetId, targetOf, type PlacedApp } from "@/lib/target.ts";
import { SyncMark } from "@/pages/sync/SyncNotices.tsx";
import { issuesOf, usePanel } from "@/live/PanelContext.ts";

const isList = (value: unknown): value is string[] => Array.isArray(value) && value.every((item) => typeof item === "string");
const toggle = (list: string[], id: string): string[] => (list.includes(id) ? list.filter((item) => item !== id) : [...list, id]);
const WORST_FIRST: Kind[] = ["bad", "wait", "ok", "off"];
const runningIn = (apps: PlacedApp[]): number => apps.filter(({ app }) => app.status === "online").length;
const worstOf = (apps: PlacedApp[]): Kind => WORST_FIRST.find((kind) => apps.some(({ app }) => statusOf(app).kind === kind)) ?? "off";

/** Os servidores, que abrem os projetos deles, que abrem os apps. */
export function ServerNav({ route }: { route: Route }): ReactNode {
  const { machines } = usePanel();
  // Os servidores começam abertos e os projetos fechados, então guarda o contrário de cada um.
  const [closedServers, setClosedServers] = useSaved<string[]>("pmx-closed-servers", [], isList);
  const [openProjects, setOpenProjects] = useSaved<string[]>("pmx-open-projects", [], isList);
  if (!machines.length) return null;
  return (
    <div className="sidebar-servers">
      <h2>Servidores</h2>
      <ul>
        {machines.map((machine) => (
          <ServerItem key={machine.id} machine={machine} route={route} open={!closedServers.includes(machine.id)} onToggle={() => setClosedServers(toggle(closedServers, machine.id))}
            openProjects={openProjects} onToggleProject={(id) => setOpenProjects(toggle(openProjects, id))} />
        ))}
      </ul>
    </div>
  );
}

interface ServerProps {
  machine: MachineInfo;
  route: Route;
  open: boolean;
  onToggle: () => void;
  openProjects: string[];
  onToggleProject: (id: string) => void;
}

function ServerItem({ machine, route, open, onToggle, openProjects, onToggleProject }: ServerProps): ReactNode {
  const apps = placedApps([machine]);
  const kind = !machine.online ? "bad" : machine.daemon ? worstOf(apps) : "wait";
  const state = !machine.online ? "desconectado" : !machine.daemon ? "PMX parado" : `${runningIn(apps)} de ${apps.length} apps rodando`;
  return (
    <li>
      <div className="nav-row">
        <a className="server-link" href={serverPath(machine.id)} title={`${machine.name}: ${state}`} aria-current={route.page === "server" && route.id === machine.id ? "page" : undefined}>
          <span className="server-mark" data-kind={kind} aria-hidden="true"><Icon name="servers" /></span>
          <span>{machine.name}</span>
          <small>{machine.online ? `${runningIn(apps)}/${apps.length}` : "fora"}</small>
        </a>
        {apps.length > 0 && <Toggle open={open} label={`Projetos de ${machine.name}`} onToggle={onToggle} />}
      </div>
      {open && apps.length > 0 && (
        <ul className="nav-branch">
          {[...Map.groupBy(apps, ({ app }) => splitKey(app.key).project)].map(([project, own]) => {
            const id = `${machine.id} ${project}`;
            return <ProjectItem key={id} project={project} apps={own} route={route} open={openProjects.includes(id)} onToggle={() => onToggleProject(id)} />;
          })}
        </ul>
      )}
    </li>
  );
}

function ProjectItem({ project, apps, route, open, onToggle }: { project: string; apps: PlacedApp[]; route: Route; open: boolean; onToggle: () => void }): ReactNode {
  const { issues } = usePanel();
  const problems = apps.reduce((sum, placed) => sum + issuesOf(issues, targetOf(placed)).length, 0);
  // Com os apps escondidos, o projeto mostra que é nele que está o app aberto.
  const holdsCurrent = route.page === "app" && apps.some((placed) => targetId(targetOf(placed)) === targetId(route));
  const current = route.page === "project" && route.project === project;
  return (
    <li>
      <div className="nav-row">
        <a href={projectPath(project)} title={`${project}: ${runningIn(apps)} de ${apps.length} rodando`} aria-current={current ? "page" : !open && holdsCurrent ? "true" : undefined}>
          <span className="status" data-kind={worstOf(apps)}><i aria-hidden="true" /></span>
          <span>{project}</span>
          <SyncMark apps={apps} />
          {!open && problems > 0 ? <span className="badge">{problems}</span> : apps.length > 1 && <small>{runningIn(apps)}/{apps.length}</small>}
        </a>
        <Toggle open={open} label={`Apps de ${project}`} onToggle={onToggle} />
      </div>
      {open && <ul className="nav-branch">{apps.map((placed) => <AppLink key={targetId(targetOf(placed))} placed={placed} route={route} />)}</ul>}
    </li>
  );
}

const Toggle = ({ open, label, onToggle }: { open: boolean; label: string; onToggle: () => void }): ReactNode => (
  <button type="button" className="icon-button" aria-expanded={open} aria-label={label} onClick={onToggle}><Icon name="chevron" /></button>
);

function AppLink({ placed, route }: { placed: PlacedApp; route: Route }): ReactNode {
  const { issues } = usePanel();
  const target = targetOf(placed);
  const problems = issuesOf(issues, target).length;
  const { kind, label } = statusOf(placed.app);
  const current = route.page === "app" && targetId(route) === targetId(target);
  return (
    <li>
      {/* Continua na mesma aba ao trocar de app. */}
      <a href={appPath(target.machineId, target.key, route.page === "app" ? route.tab : undefined)} aria-current={current ? "page" : undefined} title={`${target.key}: ${label}`}>
        <span className="status" data-kind={kind}><i aria-hidden="true" /></span>
        <span>{splitKey(target.key).name}</span>
        {problems > 0 && <span className="badge">{problems}</span>}
      </a>
    </li>
  );
}

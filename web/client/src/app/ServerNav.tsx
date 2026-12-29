import { useId, useState, type ReactNode } from "react";
import type { MachineInfo } from "@web/api.ts";
import { Icon } from "@/components/Icon.tsx";
import { statusOf, type Kind } from "@/lib/appStatus.ts";
import { plural, splitKey } from "@/lib/format.ts";
import { appPath, projectPath, serverPath, type Route } from "@/lib/route.ts";
import { useSaved } from "@/lib/saved.ts";
import { placedApps, targetId, targetOf, type PlacedApp } from "@/lib/target.ts";
import { SyncMark } from "@/pages/sync/SyncNotices.tsx";
import { issuesOf, usePanel } from "@/live/PanelContext.ts";

const isList = (value: unknown): value is string[] => Array.isArray(value) && value.every((item) => typeof item === "string");
const toggle = (list: string[], id: string): string[] => (list.includes(id) ? list.filter((item) => item !== id) : [...list, id]);
/** A altura máxima do quadro de um servidor, para ele caber na janela. */
const FLYOUT_HEIGHT = 420;
const WORST_FIRST: Kind[] = ["bad", "wait", "ok", "off"];
const runningIn = (apps: PlacedApp[]): number => apps.filter(({ app }) => app.status === "online").length;
const worstOf = (apps: PlacedApp[]): Kind => WORST_FIRST.find((kind) => apps.some(({ app }) => statusOf(app).kind === kind)) ?? "off";

/** Os servidores, que abrem os projetos deles, que abrem os apps. */
export function ServerNav({ route, folded, onConnect }: { route: Route; folded: boolean; onConnect: () => void }): ReactNode {
  const { machines } = usePanel();
  // Os servidores começam abertos e os projetos fechados, então guarda o contrário de cada um.
  const [closedServers, setClosedServers] = useSaved<string[]>("pmx-closed-servers", [], isList);
  const [openProjects, setOpenProjects] = useSaved<string[]>("pmx-open-projects", [], isList);
  if (!machines.length) return null;
  const connect = <button type="button" className="icon-button" data-name="Conectar servidor" aria-label="Conectar servidor" title={folded ? undefined : "Conectar servidor"} onClick={onConnect}><Icon name="plus" /></button>;
  return (
    <section className="sidebar-servers">
      <div className="nav-heading"><h2 className={folded ? "sr-only" : undefined}>Servidores</h2>{!folded && connect}</div>
      <ul>
        {machines.map((machine) => {
          const props = { machine, route, openProjects, onToggleProject: (id: string) => setOpenProjects(toggle(openProjects, id)) };
          return folded ? <ServerButton key={machine.id} {...props} />
            : <ServerItem key={machine.id} {...props} open={!closedServers.includes(machine.id)} onToggle={() => setClosedServers(toggle(closedServers, machine.id))} />;
        })}
      </ul>
      {folded && connect}
    </section>
  );
}

interface ServerProps {
  machine: MachineInfo;
  route: Route;
  openProjects: string[];
  onToggleProject: (id: string) => void;
}

function describe(machine: MachineInfo): { apps: PlacedApp[]; kind: Kind; state: string } {
  const apps = placedApps([machine]);
  if (!machine.online) return { apps, kind: "bad", state: "desconectado" };
  if (!machine.daemon) return { apps, kind: "wait", state: "PMX parado" };
  return { apps, kind: worstOf(apps), state: apps.length ? `${runningIn(apps)} de ${apps.length} rodando` : "nenhum app" };
}

/** Se o que está aberto na tela é deste servidor. */
const holds = (machine: MachineInfo, route: Route): boolean => (route.page === "server" ? route.id : "machineId" in route ? route.machineId : undefined) === machine.id;

function ServerItem({ open, onToggle, ...props }: ServerProps & { open: boolean; onToggle: () => void }): ReactNode {
  const { machine, route } = props;
  const { apps } = describe(machine);
  return (
    <li className="nav-server">
      <div className="nav-row">
        {/* Fechado, é ele que mostra onde a pessoa está. */}
        <ServerLink machine={machine} current={route.page === "server" && route.id === machine.id ? "page" : !open && holds(machine, route) ? "true" : undefined} />
        {apps.length > 0 && <Toggle open={open} label={`Projetos de ${machine.name}`} onToggle={onToggle} />}
      </div>
      {open && apps.length > 0 && <Projects {...props} />}
    </li>
  );
}

function ServerLink({ machine, current }: { machine: MachineInfo; current?: "page" | "true" }): ReactNode {
  const { apps, kind, state } = describe(machine);
  return (
    <a className="nav-link" href={serverPath(machine.id)} title={`${machine.name}: ${state}`} aria-current={current}>
      <span className="server-mark" data-kind={kind} aria-hidden="true"><Icon name="servers" /></span>
      <span>{machine.name}</span>
      {machine.online && machine.daemon ? <Running apps={apps} /> : <small data-short>{state}</small>}
    </a>
  );
}

/** Com o menu recolhido, o servidor abre os projetos dele em um quadro ao lado. */
function ServerButton(props: ServerProps): ReactNode {
  const { machine, route } = props;
  const id = useId();
  const [top, setTop] = useState(0);
  const { apps, kind, state } = describe(machine);
  return (
    <li>
      <button type="button" className="nav-link" popoverTarget={id} data-name={`${machine.name}: ${state}`} aria-label={`${machine.name}: ${state}`} aria-current={holds(machine, route) ? "true" : undefined}
        onClick={(e) => setTop(Math.max(8, Math.min(e.currentTarget.getBoundingClientRect().top, innerHeight - FLYOUT_HEIGHT - 8)))}>
        <span className="server-mark" data-kind={kind} aria-hidden="true"><Icon name="servers" /></span>
      </button>
      <div id={id} popover="auto" className="server-flyout" role="group" aria-label={`Projetos de ${machine.name}`} style={{ top, maxHeight: FLYOUT_HEIGHT }} onClick={(e) => (e.target as HTMLElement).closest("a") && e.currentTarget.hidePopover()}>
        <ServerLink machine={machine} current={route.page === "server" && route.id === machine.id ? "page" : undefined} />
        {apps.length > 0 && <Projects {...props} />}
      </div>
    </li>
  );
}

function Projects({ machine, route, openProjects, onToggleProject }: ServerProps): ReactNode {
  return (
    <ul className="nav-branch">
      {[...Map.groupBy(placedApps([machine]), ({ app }) => splitKey(app.key).project)].map(([project, own]) => {
        const id = `${machine.id} ${project}`;
        return <ProjectItem key={id} machineId={machine.id} project={project} apps={own} route={route} open={openProjects.includes(id)} onToggle={() => onToggleProject(id)} />;
      })}
    </ul>
  );
}

function ProjectItem({ machineId, project, apps, route, open: wanted, onToggle }: { machineId: string; project: string; apps: PlacedApp[]; route: Route; open: boolean; onToggle: () => void }): ReactNode {
  const { issues } = usePanel();
  // Com um app só, abrir o projeto repetiria a mesma linha.
  const many = apps.length > 1;
  const open = wanted && many;
  const problems = apps.reduce((sum, placed) => sum + issuesOf(issues, targetOf(placed)).length, 0);
  // Com os apps escondidos, o projeto mostra que é nele que está o app aberto.
  const holdsCurrent = route.page === "app" && apps.some((placed) => targetId(targetOf(placed)) === targetId(route));
  const current = route.page === "project" && route.machineId === machineId && route.project === project;
  return (
    <li>
      <div className="nav-row">
        <a className="nav-link" href={projectPath(machineId, project)} title={`${project}: ${runningIn(apps)} de ${apps.length} rodando`} aria-current={current ? "page" : !open && holdsCurrent ? "true" : undefined}>
          <span className="status" data-kind={worstOf(apps)}><i aria-hidden="true" /></span>
          <span>{project}</span>
          <SyncMark apps={apps} />
          {!open && problems > 0 && <span className="badge" title={plural(problems, "problema em aberto", "problemas em aberto")}>{problems}</span>}
          {many && <Running apps={apps} />}
        </a>
        {many && <Toggle open={open} label={`Apps de ${project}`} onToggle={onToggle} />}
      </div>
      {open && <ul className="nav-branch">{apps.map((placed) => <AppLink key={targetId(targetOf(placed))} placed={placed} route={route} />)}</ul>}
    </li>
  );
}

/** Quantos rodam. Muda de cor quando falta algum. */
const Running = ({ apps }: { apps: PlacedApp[] }): ReactNode => <small data-short={runningIn(apps) < apps.length || undefined}>{runningIn(apps)}/{apps.length}</small>;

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
      <a className="nav-link" href={appPath(target.machineId, target.key, route.page === "app" ? route.tab : undefined)} aria-current={current ? "page" : undefined} title={`${target.key}: ${label}`}>
        <span className="status" data-kind={kind}><i aria-hidden="true" /></span>
        <span>{splitKey(target.key).name}</span>
        {problems > 0 && <span className="badge">{problems}</span>}
      </a>
    </li>
  );
}

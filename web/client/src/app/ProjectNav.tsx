import type { ReactNode } from "react";
import { Icon } from "@/components/Icon.tsx";
import { statusOf, type Kind } from "@/lib/appStatus.ts";
import { splitKey } from "@/lib/format.ts";
import { appPath, projectPath, type Route } from "@/lib/route.ts";
import { useSaved } from "@/lib/saved.ts";
import { placedApps, targetId, targetOf, type PlacedApp } from "@/lib/target.ts";
import { issuesOf, usePanel } from "@/live/PanelContext.ts";

const isList = (value: unknown): value is string[] => Array.isArray(value) && value.every((item) => typeof item === "string");
const WORST_FIRST: Kind[] = ["bad", "wait", "ok", "off"];

/** Os projetos, cada um com os apps dele, que dá para recolher. */
export function ProjectNav({ route }: { route: Route }): ReactNode {
  const { machines } = usePanel();
  const [closed, setClosed] = useSaved<string[]>("pmx-closed-projects", [], isList);
  const projects = Map.groupBy(placedApps(machines), ({ app }) => splitKey(app.key).project);
  if (!projects.size) return null;
  return (
    <div className="sidebar-projects">
      <h2>Projetos</h2>
      <ul>
        {[...projects].map(([project, apps]) => {
          const open = !closed.includes(project);
          const kinds = apps.map(({ app }) => statusOf(app).kind);
          const worst = WORST_FIRST.find((kind) => kinds.includes(kind));
          const running = apps.filter(({ app }) => app.status === "online").length;
          return (
            <li key={project}>
              <div className="project-head">
                <a href={projectPath(project)} title={`${project}: ${running} de ${apps.length} rodando`} aria-current={route.page === "project" && route.project === project ? "page" : undefined}>
                  <span className="project-mark" data-kind={worst} aria-hidden="true">{project.slice(0, 2)}</span>
                  <span>{project}</span>
                  <small>{running}/{apps.length}</small>
                </a>
                <button type="button" className="icon-button" aria-expanded={open} aria-label={`Apps de ${project}`} onClick={() => setClosed(open ? [...closed, project] : closed.filter((p) => p !== project))}><Icon name="chevron" /></button>
              </div>
              {open && <ul className="project-apps">{apps.map((placed) => <AppLink key={targetId(targetOf(placed))} placed={placed} route={route} />)}</ul>}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function AppLink({ placed, route }: { placed: PlacedApp; route: Route }): ReactNode {
  const { machines, issues } = usePanel();
  const target = targetOf(placed);
  const problems = issuesOf(issues, target).length;
  const { kind, label } = statusOf(placed.app);
  const current = route.page === "app" && targetId(route) === targetId(target);
  return (
    <li>
      {/* Continua na mesma aba ao trocar de app. */}
      <a href={appPath(target.machineId, target.key, route.page === "app" ? route.tab : undefined)} aria-current={current ? "page" : undefined} title={`${target.key} em ${placed.machine.name}: ${label}`}>
        <span className="status" data-kind={kind}><i aria-hidden="true" /></span>
        <span>{splitKey(target.key).name}{machines.length > 1 && <small> {placed.machine.name}</small>}</span>
        {problems > 0 && <span className="badge">{problems}</span>}
      </a>
    </li>
  );
}

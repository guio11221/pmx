import type { ReactNode } from "react";
import { Icon } from "@/components/Icon.tsx";
import { Logo } from "@/components/Logo.tsx";
import { statusOf } from "@/lib/appStatus.ts";
import { splitKey } from "@/lib/format.ts";
import { appPath, projectPath, type Route } from "@/lib/route.ts";
import { placedApps, targetId, targetOf } from "@/lib/target.ts";
import { issuesOf, usePanel } from "@/live/PanelContext.ts";
import { MENU } from "./menu.ts";

/** O menu e todos os apps. No celular, abre por cima da página. */
export function Sidebar({ route, open, onClose }: { route: Route; open: boolean; onClose: () => void }): ReactNode {
  const { user, machines, issues } = usePanel();
  const apps = placedApps(machines);
  const page = route.page === "issue" ? "issues" : route.page === "server" ? "servers" : route.page;
  const current = route.page === "app" ? targetId(route) : undefined;
  const tab = route.page === "app" ? route.tab : undefined;
  return (
    <>
      {open && <button type="button" className="sidebar-shade" aria-label="Fechar o menu" onClick={onClose} />}
      <nav className={open ? "sidebar open" : "sidebar"} aria-label="Menu">
        <a href="#/servers" className="home" aria-label="PMX, processos"><Logo /></a>
        <ul>
          {MENU.map(({ page: id, icon, label }) => (
            <li key={id}>
              <a href={`#/${id}`} aria-current={page === id ? "page" : undefined}>
                <Icon name={icon} /><span>{label}</span>
                {id === "issues" && issues.length > 0 && <span className="badge">{issues.length}</span>}
              </a>
            </li>
          ))}
        </ul>
        {apps.length > 0 && (
          <div className="sidebar-apps">
            <h2>Seus projetos</h2>
            <ul>
              {[...Map.groupBy(apps, ({ app }) => splitKey(app.key).project)].map(([project, own]) => [
                <li key={project} className="sidebar-project"><a href={projectPath(project)} aria-current={route.page === "project" && route.project === project ? "page" : undefined}><Icon name="apps" /><span>{project}</span></a></li>,
                ...own.map((placed) => {
                  const target = targetOf(placed);
                  const id = targetId(target);
                  const problems = issuesOf(issues, target).length;
                  const { kind, label } = statusOf(placed.app);
                  return (
                    <li key={id}>
                      {/* Continua na mesma aba ao trocar de app. */}
                      <a href={appPath(target.machineId, target.key, tab)} aria-current={current === id ? "page" : undefined} title={`${target.key} em ${placed.machine.name}: ${label}`}>
                        <span className="status" data-kind={kind}><i aria-hidden="true" /></span>
                        <span>{splitKey(target.key).name}{machines.length > 1 && <small> {placed.machine.name}</small>}</span>
                        {problems > 0 && <span className="badge">{problems}</span>}
                      </a>
                    </li>
                  );
                }),
              ])}
            </ul>
          </div>
        )}
        <a href="#/account" className="sidebar-user" aria-current={page === "account" ? "page" : undefined}><Icon name="user" /><span>{user.name}</span></a>
      </nav>
    </>
  );
}

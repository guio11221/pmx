import type { ReactNode } from "react";
import { Icon } from "@/components/Icon.tsx";
import { Logo, LogoMark } from "@/components/Logo.tsx";
import { plural } from "@/lib/format.ts";
import type { Route } from "@/lib/route.ts";
import { useSaved } from "@/lib/saved.ts";
import { usePanel } from "@/live/PanelContext.ts";
import { MENU_GROUPS } from "./menu.ts";
import { ServerNav } from "./ServerNav.tsx";

const isFolded = (value: unknown): value is boolean => typeof value === "boolean";
const initials = (name: string): string => name.trim().split(/\s+/).slice(0, 2).map((word) => word[0]).join("").toUpperCase();

/** O menu e os servidores, com os projetos deles. Pode ficar só com os ícones. No celular, abre por cima da página. */
export function Sidebar({ route, open, onClose }: { route: Route; open: boolean; onClose: () => void }): ReactNode {
  const { user, machines, issues } = usePanel();
  const [folded, setFolded] = useSaved("pmx-folded-menu", false, isFolded);
  const page = route.page === "issue" ? "issues" : route.page === "server" ? "servers" : route.page;
  const online = machines.filter((m) => m.online).length;
  const foldLabel = folded ? "Abrir o menu" : "Recolher o menu";
  return (
    <>
      {open && <button type="button" className="sidebar-shade" aria-label="Fechar o menu" onClick={onClose} />}
      <nav className={open ? "sidebar open" : "sidebar"} data-folded={folded || undefined} aria-label="Menu">
        <header>
          <a href="#/servers" className="home" aria-label="PMX, processos"><Logo /><LogoMark /></a>
          <button type="button" className="icon-button fold-button" aria-label={foldLabel} title={foldLabel} aria-expanded={!folded} onClick={() => setFolded(!folded)}><Icon name="sidebar" /></button>
        </header>
        <div className="sidebar-scroll">
          {MENU_GROUPS.map(({ title, items }) => (
            <section key={title}>
              <h2>{title}</h2>
              <ul>
                {items.map(({ page: id, icon, label }) => (
                  <li key={id}>
                    <a href={`#/${id}`} title={folded ? label : undefined} aria-current={page === id ? "page" : undefined}>
                      <Icon name={icon} /><span>{label}</span>
                      {id === "issues" && issues.length > 0 && <span className="badge" aria-label={plural(issues.length, "em aberto", "em aberto")}>{issues.length}</span>}
                    </a>
                  </li>
                ))}
              </ul>
            </section>
          ))}
          <ServerNav route={route} />
        </div>
        <a href="#/account" className="sidebar-user" title={folded ? user.name : undefined} aria-current={page === "account" ? "page" : undefined}>
          <span className="avatar" aria-hidden="true">{initials(user.name)}</span>
          <span><b>{user.name}</b><small>{machines.length ? `${online} de ${plural(machines.length, "servidor", "servidores")} no ar` : "Sua conta"}</small></span>
        </a>
      </nav>
    </>
  );
}

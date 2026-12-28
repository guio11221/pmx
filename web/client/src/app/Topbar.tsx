import type { ReactNode } from "react";
import { Icon } from "@/components/Icon.tsx";
import { Segmented } from "@/components/Segmented.tsx";
import { plural, splitKey } from "@/lib/format.ts";
import { projectPath, serverPath, type Route } from "@/lib/route.ts";
import { setTheme, THEMES, useTheme } from "@/lib/theme.ts";
import { usePanel } from "@/live/PanelContext.ts";
import { Attention, findAttention } from "@/pages/overview/Attention.tsx";
import { Flyout } from "./Flyout.tsx";
import { MENU_GROUPS } from "./menu.ts";

interface Props {
  route: Route;
  onMenu: () => void;
  onSearch: () => void;
  onConnect: () => void;
  onSignOut: () => void;
}

const MAX_PENDING = 6;
const initials = (name: string): string => name.trim().split(/\s+/).slice(0, 2).map((word) => word[0]).join("").toUpperCase();

export function Topbar({ route, onMenu, onSearch, onConnect, onSignOut }: Props): ReactNode {
  const { machines } = usePanel();
  return (
    <header className="topbar">
      <button type="button" className="icon-button menu-button" aria-label="Abrir o menu" onClick={onMenu}><Icon name="menu" /></button>
      <Trail route={route} />
      <button type="button" className="search-button" aria-label="Buscar" onClick={onSearch}><Icon name="search" /><span>Buscar app ou tela</span><kbd>Ctrl K</kbd></button>
      {machines.length > 0 && <button type="button" className="primary" aria-label="Conectar servidor" onClick={onConnect}><Icon name="plus" /><span>Conectar servidor</span></button>}
      <Pending />
      <UserMenu onSignOut={onSignOut} />
    </header>
  );
}

/** O que precisa de alguém, à mão em qualquer tela. */
function Pending(): ReactNode {
  const { machines, issues } = usePanel();
  const items = findAttention(machines, issues);
  const label = items.length ? plural(items.length, "item precisa de atenção", "itens precisam de atenção") : "Nada precisa de atenção";
  return (
    <Flyout label={label} className="icon-button bell" button={<><Icon name="alerts" />{items.length > 0 && <span>{items.length > 9 ? "9+" : items.length}</span>}</>}>
      <header><h2>Precisa de atenção</h2><a href="#/overview">Visão geral</a></header>
      <Attention items={items.slice(0, MAX_PENDING)} />
      {items.length > MAX_PENDING && <p className="flyout-foot">e mais {items.length - MAX_PENDING}</p>}
    </Flyout>
  );
}

function UserMenu({ onSignOut }: { onSignOut: () => void }): ReactNode {
  const { user } = usePanel();
  const theme = useTheme();
  return (
    <Flyout label={`Conta de ${user.name}`} className="user-button" button={<><span className="avatar" aria-hidden="true">{initials(user.name)}</span><b>{user.name}</b><Icon name="chevron" /></>}>
      <header className="flyout-user"><span className="avatar" aria-hidden="true">{initials(user.name)}</span><p><b>{user.name}</b><small>{user.email}</small></p></header>
      <div className="flyout-row"><span className="muted">Tema</span><Segmented label="Tema" options={THEMES} value={theme} onChange={setTheme} /></div>
      <nav className="flyout-links" aria-label="Sua conta">
        <a href="#/account"><Icon name="user" />Conta e senha</a>
        <button type="button" data-closes onClick={onSignOut}><Icon name="exit" />Sair</button>
      </nav>
    </Flyout>
  );
}

/** Onde esta tela fica, com o caminho de volta. */
function Trail({ route }: { route: Route }): ReactNode {
  const { machines } = usePanel();
  const steps: Array<{ label: string; href?: string }> = [];
  if (route.page === "app") {
    const { project, name } = splitKey(route.key);
    steps.push({ label: machines.find((m) => m.id === route.machineId)?.name ?? "Processos", href: serverPath(route.machineId) }, { label: project, href: projectPath(project) }, { label: name });
  } else if (route.page === "issue") steps.push({ label: "Problemas", href: "#/issues" }, { label: "Detalhes" });
  else if (route.page === "server") steps.push({ label: "Processos", href: "#/servers" }, { label: machines.find((m) => m.id === route.id)?.name ?? "Servidor" });
  else if (route.page === "project") steps.push({ label: "Processos", href: "#/servers" }, { label: route.project });
  else {
    const group = MENU_GROUPS.find(({ items }) => items.some(({ page }) => page === route.page));
    if (group) steps.push({ label: group.title });
    steps.push({ label: group?.items.find(({ page }) => page === route.page)?.label ?? "Sua conta" });
  }
  return (
    <nav className="trail" aria-label="Você está em">
      <ol>{steps.map(({ label, href }, i) => <li key={i} aria-current={i === steps.length - 1 ? "page" : undefined}>{href ? <a href={href}>{label}</a> : label}</li>)}</ol>
    </nav>
  );
}

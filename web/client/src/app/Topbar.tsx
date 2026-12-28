import type { ReactNode } from "react";
import { Icon } from "@/components/Icon.tsx";
import { splitKey } from "@/lib/format.ts";
import { projectPath, serverPath, type Route } from "@/lib/route.ts";
import { MENU } from "./menu.ts";
import { usePanel } from "@/live/PanelContext.ts";

interface Props {
  route: Route;
  onMenu: () => void;
  onSearch: () => void;
  onConnect: () => void;
}

export function Topbar({ route, onMenu, onSearch, onConnect }: Props): ReactNode {
  const { machines } = usePanel();
  return (
    <header className="topbar">
      <button type="button" className="icon-button menu-button" aria-label="Abrir o menu" onClick={onMenu}><Icon name="menu" /></button>
      <Trail route={route} />
      <button type="button" className="search-button" aria-label="Buscar" onClick={onSearch}><Icon name="search" /><span>Buscar app ou tela</span><kbd>Ctrl K</kbd></button>
      {machines.length > 0 && <button type="button" className="primary" onClick={onConnect}><Icon name="plus" /><span>Conectar<span className="wide-only"> servidor</span></span></button>}
    </header>
  );
}

/** O caminho de volta, nas telas que ficam dentro de outra. */
function Trail({ route }: { route: Route }): ReactNode {
  const { machines } = usePanel();
  const steps: Array<{ label: string; href?: string }> = [];
  if (route.page === "app") {
    const { project, name } = splitKey(route.key);
    steps.push({ label: machines.find((m) => m.id === route.machineId)?.name ?? "Processos", href: serverPath(route.machineId) }, { label: project, href: projectPath(project) }, { label: name });
  } else if (route.page === "issue") steps.push({ label: "Problemas", href: "#/issues" }, { label: "Detalhes" });
  else if (route.page === "server") steps.push({ label: "Processos", href: "#/servers" }, { label: machines.find((m) => m.id === route.id)?.name ?? "Servidor" });
  else if (route.page === "project") steps.push({ label: "Processos", href: "#/servers" }, { label: route.project });
  else steps.push({ label: MENU.find(({ page }) => page === route.page)?.label ?? "Sua conta" });
  return (
    <nav className="trail" aria-label="Você está em">
      <ol>{steps.map(({ label, href }, i) => <li key={i} aria-current={i === steps.length - 1 ? "page" : undefined}>{href ? <a href={href}>{label}</a> : label}</li>)}</ol>
    </nav>
  );
}

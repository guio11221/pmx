import { useEffect, useState, type ReactNode, type SyntheticEvent } from "react";
import { Icon } from "@/components/Icon.tsx";
import { Logo, LogoMark } from "@/components/Logo.tsx";
import { plural } from "@/lib/format.ts";
import type { Route } from "@/lib/route.ts";
import { useSaved } from "@/lib/saved.ts";
import { useMedia } from "@/lib/useMedia.ts";
import { usePanel } from "@/live/PanelContext.ts";
import { Pending, UserMenu } from "./AccountMenus.tsx";
import { MENU_GROUPS } from "./menu.ts";
import { ServerNav } from "./ServerNav.tsx";

const isFolded = (value: unknown): value is boolean => typeof value === "boolean";

interface Props {
  route: Route;
  open: boolean;
  onClose: () => void;
  onSearch: () => void;
  onConnect: () => void;
  onSignOut: () => void;
}

/** A busca, o menu, os servidores com os projetos deles e a conta. Pode ficar só com os ícones. No celular, abre inteiro por cima da página. */
export function Sidebar({ route, open, onClose, onSearch, onConnect, onSignOut }: Props): ReactNode {
  const { issues } = usePanel();
  const [saved, setFolded] = useSaved("pmx-folded-menu", false, isFolded);
  const wide = useMedia("(min-width: 861px)");
  const folded = saved && wide;
  const [tip, setTip] = useState<{ text: string; top: number }>();
  const page = route.page === "issue" ? "issues" : route.page;

  useEffect(() => {
    if (!wide) return;
    const onKey = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.shiftKey || event.altKey || event.key.toLowerCase() !== "b") return;
      event.preventDefault();
      setTip(undefined);
      setFolded(!saved);
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  });
  // Um nome só, solto na janela, porque a rolagem do menu cortaria o que saísse dele.
  const showTip = ({ target }: SyntheticEvent) => {
    const item = folded ? (target as Element).closest<HTMLElement>("[data-name]") : null;
    if (!item) return setTip(undefined);
    const { top, height } = item.getBoundingClientRect();
    setTip({ text: item.dataset.name!, top: top + height / 2 });
  };
  const hideTip = () => setTip(undefined);
  return (
    <>
      {open && <button type="button" className="sidebar-shade" aria-label="Fechar o menu" onClick={onClose} />}
      <nav className={open ? "sidebar open" : "sidebar"} data-folded={folded || undefined} aria-label="Menu" onPointerOver={showTip} onPointerLeave={hideTip} onFocus={showTip} onBlur={hideTip} onClick={hideTip}>
        <header><a href="#/servers" className="home" aria-label="PMX, processos">{folded ? <LogoMark /> : <Logo />}</a>{wide && !folded && <Pending />}</header>
        {/* Na borda, no mesmo lugar com o menu aberto ou recolhido. */}
        {wide && <button type="button" className="fold-button" title={folded ? "Abrir o menu (Ctrl B)" : "Recolher o menu (Ctrl B)"} aria-label={folded ? "Abrir o menu" : "Recolher o menu"} aria-expanded={!folded} onClick={() => setFolded(!saved)}><Icon name="chevron" /></button>}
        {wide && <button type="button" className="search-button" data-name="Buscar (Ctrl K)" aria-label="Buscar app ou tela" onClick={onSearch}><Icon name="search" />{!folded && <><span>Buscar</span><kbd>Ctrl K</kbd></>}</button>}
        <div className="sidebar-scroll" onScroll={hideTip}>
          {MENU_GROUPS.map(({ title, items }) => (
            <section key={title ?? ""} className="nav-group">
              {title && <h2 className={folded ? "sr-only" : undefined}>{title}</h2>}
              <ul>
                {items.map(({ page: id, icon, label }) => (
                  <li key={id}>
                    <a className="nav-link" href={`#/${id}`} data-name={label} aria-current={page === id ? "page" : undefined}>
                      <Icon name={icon} /><span className={folded ? "sr-only" : undefined}>{label}</span>
                      {id === "issues" && issues.length > 0 && <span className="badge" aria-label={plural(issues.length, "em aberto", "em aberto")}>{issues.length > 99 ? "99+" : issues.length}</span>}
                    </a>
                  </li>
                ))}
              </ul>
            </section>
          ))}
          <ServerNav route={route} folded={folded} onConnect={onConnect} />
        </div>
        {wide && (
          <footer>
            {folded && <Pending />}
            <UserMenu onSignOut={onSignOut} />
          </footer>
        )}
        {folded && tip && <div className="nav-tip" style={{ top: tip.top }} aria-hidden="true">{tip.text}</div>}
      </nav>
    </>
  );
}

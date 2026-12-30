import { useEffect, useState, type ReactNode, type SyntheticEvent } from "react";
import { Icon } from "@/components/Icon.tsx";
import { Logo, LogoMark } from "@/components/Logo.tsx";
import { plural } from "@/lib/format.ts";
import { pagePath, type GlobalPage, type Route } from "@/lib/route.ts";
import { useSaved } from "@/lib/saved.ts";
import { useMedia } from "@/lib/useMedia.ts";
import { usePanel } from "@/live/PanelContext.ts";
import { groupProjects } from "@/pages/projects/groupProjects.ts";
import { menuFor, menuPageOf } from "./menu.ts";

const isFolded = (value: unknown): value is boolean => typeof value === "boolean";

interface Props {
  route: Route;
  open: boolean;
  onClose: () => void;
}

/** Todas as telas. Pode ficar só com os ícones. No celular, abre inteiro por cima da página. */
export function Sidebar({ route, open, onClose }: Props): ReactNode {
  const panel = usePanel();
  const { issues, machines } = panel;
  const [saved, setFolded] = useSaved("pmx-folded-menu", false, isFolded);
  const wide = useMedia("(min-width: 861px)");
  const folded = saved && wide;
  const [tip, setTip] = useState<{ text: string; top: number }>();
  const page = menuPageOf(route);
  const online = machines.filter((m) => m.online).length;
  /** Quanto há em cada tela. Em destaque, o que pede atenção. */
  const amounts: Partial<Record<GlobalPage, { text: string; label: string; alert?: boolean }>> = {
    projects: { text: String(groupProjects(machines, issues).length), label: "projetos" },
    servers: { text: online < machines.length ? `${online}/${machines.length}` : String(machines.length), label: "conectados", alert: online < machines.length },
    ...(issues.length > 0 && { issues: { text: issues.length > 99 ? "99+" : String(issues.length), label: plural(issues.length, "em aberto", "em aberto"), alert: true } }),
  };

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
        <header><a href="/" className="home" aria-label="PMX, visão geral">{folded ? <LogoMark /> : <Logo />}</a></header>
        {/* Na borda, no mesmo lugar com o menu aberto ou recolhido. */}
        {wide && <button type="button" className="fold-button" title={folded ? "Abrir o menu (Ctrl B)" : "Recolher o menu (Ctrl B)"} aria-label={folded ? "Abrir o menu" : "Recolher o menu"} aria-expanded={!folded} onClick={() => setFolded(!saved)}><Icon name="chevron" /></button>}
        <div className="sidebar-scroll" onScroll={hideTip}>
          {menuFor(panel).map(({ title, items }) => (
            <section key={title} className="nav-group">
              <h2 className={folded ? "sr-only" : undefined}>{title}</h2>
              <ul>
                {items.map(({ page: id, icon, label }) => (
                  <li key={id}>
                    <a className="nav-link" href={pagePath(id)} data-name={label} aria-current={page === id ? "page" : undefined}>
                      <Icon name={icon} /><span className={folded ? "sr-only" : undefined}>{label}</span>
                      {amounts[id] && <span className={amounts[id].alert ? "badge" : "nav-amount"} aria-label={`${amounts[id].text} ${amounts[id].label}`}>{amounts[id].text}</span>}
                    </a>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
        {folded && tip && <div className="nav-tip" style={{ top: tip.top }} aria-hidden="true">{tip.text}</div>}
      </nav>
    </>
  );
}

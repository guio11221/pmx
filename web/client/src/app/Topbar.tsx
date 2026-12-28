import type { ReactNode } from "react";
import { Icon } from "@/components/Icon.tsx";
import { Logo } from "@/components/Logo.tsx";
import { Pending, UserMenu } from "./AccountMenus.tsx";

/** Só no celular, onde o menu fica escondido. No computador, isto tudo está nele. */
export function Topbar({ onMenu, onSearch, onSignOut }: { onMenu: () => void; onSearch: () => void; onSignOut: () => void }): ReactNode {
  return (
    <header className="topbar">
      <button type="button" className="icon-button" aria-label="Abrir o menu" onClick={onMenu}><Icon name="menu" /></button>
      <a href="#/servers" className="home" aria-label="PMX, processos"><Logo /></a>
      <button type="button" className="icon-button" aria-label="Buscar" onClick={onSearch}><Icon name="search" /></button>
      <Pending />
      <UserMenu onSignOut={onSignOut} />
    </header>
  );
}

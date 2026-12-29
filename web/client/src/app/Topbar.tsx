import type { ReactNode } from "react";
import { Icon } from "@/components/Icon.tsx";
import { Logo } from "@/components/Logo.tsx";
import { Pending, UserMenu } from "./AccountMenus.tsx";

interface Props {
  /** Se há espaço para o menu lateral ao lado. No celular, ele fica escondido, e a barra o abre. */
  wide: boolean;
  onMenu: () => void;
  onSearch: () => void;
  /** Mostra ou esconde o terminal embaixo. Ausente onde ele não cabe. */
  onTerminal?: () => void;
  docked: boolean;
  onSignOut: () => void;
}

/** A barra de todas as telas: a busca, o que precisa de atenção e a conta. */
export function Topbar({ wide, onMenu, onSearch, onTerminal, docked, onSignOut }: Props): ReactNode {
  return (
    <header className="topbar">
      {wide ? (
        <button type="button" className="search-button" aria-keyshortcuts="Control+K" onClick={onSearch}>
          <Icon name="search" /><span>Buscar app, projeto, servidor ou tela</span><kbd>Ctrl K</kbd>
        </button>
      ) : (
        <>
          <button type="button" className="icon-button" aria-label="Abrir o menu" onClick={onMenu}><Icon name="menu" /></button>
          <a href="#/servers" className="home" aria-label="PMX, processos"><Logo /></a>
          <button type="button" className="icon-button" aria-label="Buscar" onClick={onSearch}><Icon name="search" /></button>
        </>
      )}
      <div className="topbar-end">
        {onTerminal && <button type="button" className="icon-button" aria-label="Terminal embaixo" title="Terminal (Ctrl e a tecla à esquerda do 1)" aria-pressed={docked} onClick={onTerminal}><Icon name="terminal" /></button>}
        <Pending />
        <UserMenu onSignOut={onSignOut} />
      </div>
    </header>
  );
}

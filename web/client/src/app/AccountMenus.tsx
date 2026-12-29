import type { ReactNode } from "react";
import { Icon } from "@/components/Icon.tsx";
import { Segmented } from "@/components/Segmented.tsx";
import { plural } from "@/lib/format.ts";
import { setTheme, THEMES, useTheme } from "@/lib/theme.ts";
import { usePanel } from "@/live/PanelContext.ts";
import { Attention, findAttention } from "@/pages/overview/Attention.tsx";
import { Flyout } from "./Flyout.tsx";

const MAX_PENDING = 6;
const initials = (name: string): string => name.trim().split(/\s+/).slice(0, 2).map((word) => word[0]).join("").toUpperCase();

/** O que precisa de alguém, à mão em qualquer tela. */
export function Pending(): ReactNode {
  const { machines, issues } = usePanel();
  const items = findAttention(machines, issues);
  const label = items.length ? plural(items.length, "item precisa de atenção", "itens precisam de atenção") : "Nada precisa de atenção";
  return (
    <Flyout label={label} className="icon-button bell" button={<><Icon name="alerts" />{items.length > 0 && <span>{items.length > 9 ? "9+" : items.length}</span>}</>}>
      <header><h2>Precisa de atenção</h2>{items.length > 0 && <span className="badge">{items.length}</span>}</header>
      <Attention items={items.slice(0, MAX_PENDING)} icons />
      <a className="flyout-foot" href="#/overview">{items.length > MAX_PENDING ? `Ver os ${items.length} na Visão geral` : "Abrir a Visão geral"}</a>
    </Flyout>
  );
}

export function UserMenu({ onSignOut }: { onSignOut: () => void }): ReactNode {
  const { user } = usePanel();
  const theme = useTheme();
  const avatar = <span className="avatar" aria-hidden="true">{initials(user.name)}</span>;
  return (
    <Flyout label={`Conta de ${user.name}`} className="user-button" button={<>{avatar}<b>{user.name}</b><Icon name="chevron" /></>}>
      <header className="flyout-user">{avatar}<p><b>{user.name}</b><small>{user.email}</small></p></header>
      <div className="flyout-row"><span className="muted">Tema</span><Segmented label="Tema" options={THEMES} value={theme} onChange={setTheme} /></div>
      <nav className="flyout-links" aria-label="Sua conta">
        <a href="#/account"><Icon name="user" />Conta e senha</a>
        <button type="button" data-closes onClick={onSignOut}><Icon name="exit" />Sair</button>
      </nav>
    </Flyout>
  );
}

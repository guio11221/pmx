import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode, type RefObject } from "react";
import { Icon, type IconName } from "./Icon.tsx";

export interface MenuItem {
  label: string;
  icon?: IconName;
  /** O atalho que faz o mesmo. */
  keys?: string;
  /** Começa outro assunto: leva uma linha em cima. */
  apart?: boolean;
  danger?: boolean;
  disabled?: boolean;
  onSelect: () => void;
}
export type MenuItems = Array<MenuItem | false | undefined>;

const GAP = 4;
const MARGIN = 8;

interface ListProps {
  items: MenuItems;
  style: CSSProperties;
  /** Se não couber embaixo, o fim da lista fica nesta altura. */
  bottom: number;
  /** Um clique aqui não fecha: quem decide é o próprio botão. */
  owner?: RefObject<HTMLElement | null>;
  /** `back`: a pessoa desistiu pelo teclado, e o foco volta a quem abriu. */
  onClose: (back?: boolean) => void;
}

function MenuList({ items, style, bottom, owner, onClose }: ListProps): ReactNode {
  const list = useRef<HTMLDivElement>(null);
  const latest = useRef(onClose);
  latest.current = onClose;
  useEffect(() => {
    const element = list.current!;
    const close = () => latest.current();
    const outside = (e: Event) => !(owner?.current ?? element).contains(e.target as Node) && close();
    addEventListener("pointerdown", outside, true);
    addEventListener("scroll", outside, true);
    addEventListener("resize", close);
    // Na camada de cima do navegador: a célula fixa da linha seguinte cobriria o menu.
    element.showPopover();
    // Perto do fim da janela, abre para cima e para a esquerda.
    const { height, bottom: end, right } = element.getBoundingClientRect();
    if (end + MARGIN > innerHeight) element.style.top = `${Math.max(MARGIN, bottom - height)}px`;
    if (right + MARGIN > innerWidth && element.style.left) element.style.left = `${Math.max(MARGIN, parseFloat(element.style.left) - (right + MARGIN - innerWidth))}px`;
    // Sem nada que dê para escolher, a própria lista recebe o Esc.
    (element.querySelector<HTMLElement>("button:enabled") ?? element).focus();
    return () => {
      removeEventListener("pointerdown", outside, true);
      removeEventListener("scroll", outside, true);
      removeEventListener("resize", close);
    };
  }, [owner]);
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === "Escape") {
      event.stopPropagation();
      onClose(true);
    }
    const step = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
    if (!step) return;
    event.preventDefault();
    const all = [...list.current!.querySelectorAll<HTMLElement>("button:enabled")];
    all.at((all.indexOf(document.activeElement as HTMLElement) + step) % all.length)?.focus();
  };
  return (
    <div ref={list} popover="manual" className="menu-list" role="menu" tabIndex={-1} style={style} onKeyDown={onKeyDown} onContextMenu={(e) => e.preventDefault()}>
      {items.map((item) => item && (
        <button key={item.label} type="button" role="menuitem" className={[item.danger && "danger", item.apart && "apart"].filter(Boolean).join(" ") || undefined} disabled={item.disabled} onClick={() => { onClose(); item.onSelect(); }}>
          <Icon name={item.icon ?? "chevron"} />{item.label}{item.keys && <kbd>{item.keys}</kbd>}
        </button>
      ))}
    </div>
  );
}

/** Um botão "⋯" com as ações que não cabem na linha. Fica preso à janela, então uma tabela com rolagem não o corta. */
/** Com `text`, o botão mostra a escolha atual, e a lista abre alinhada à esquerda dele. */
export function Menu({ label, icon = "more", text, items }: { label: string; icon?: IconName; text?: string; items: MenuItems }): ReactNode {
  const [place, setPlace] = useState<{ style: CSSProperties; bottom: number }>();
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const toggle = () => {
    const { top, bottom, right, left } = button.current!.getBoundingClientRect();
    setPlace(place ? undefined : { bottom: top - GAP, style: { top: bottom + GAP, ...(text === undefined ? { right: document.documentElement.clientWidth - right } : { left, right: "auto" }) } });
  };
  return (
    <div className="menu" ref={root} onClick={(e) => e.stopPropagation()}>
      <button ref={button} type="button" className={text === undefined ? "icon-button" : "menu-text"} aria-haspopup="menu" aria-expanded={place !== undefined} aria-label={label} title={label} onClick={toggle}><Icon name={icon} />{text !== undefined && <><b>{text}</b><Icon name="chevron" /></>}</button>
      {place && <MenuList items={items} {...place} owner={root} onClose={(back) => { setPlace(undefined); if (back) button.current?.focus(); }} />}
    </div>
  );
}

/** O menu do botão direito, onde o ponteiro está. */
export function ContextMenu({ at, items, onClose }: { at: { x: number; y: number }; items: MenuItems; onClose: () => void }): ReactNode {
  return <MenuList key={`${at.x} ${at.y}`} items={items} style={{ top: at.y, left: at.x }} bottom={at.y} onClose={onClose} />;
}

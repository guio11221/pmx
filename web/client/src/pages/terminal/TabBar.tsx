import { useEffect, useRef, useState, type CSSProperties, type PointerEvent, type ReactNode } from "react";
import type { MachineInfo } from "@web/api.ts";
import { Icon } from "@/components/Icon.tsx";
import { ContextMenu } from "@/components/Menu.tsx";
import { nameOf, shortWhere, whereOf } from "./places.ts";
import type { Point } from "./Screen.ts";
import { MAX_PANES, type TerminalCenter, type TerminalGroup, type TerminalTab } from "./TerminalCenter.ts";

/** Menos que isto é um clique com a mão tremendo. */
const DRAG_FROM = 6;

export const KINDS = { opening: "wait", open: "ok", waiting: "wait", locked: "wait", ended: "off" };

interface Props {
  center: TerminalCenter;
  groups: TerminalGroup[];
  /** A aba aberta. */
  current: string | undefined;
  active: string | undefined;
  machines: MachineInfo[];
  colors: Map<string, string>;
  onClose: (tabs: TerminalTab[]) => void;
  onRename: (tab: TerminalTab) => void;
}

/** As abas. Dá para arrastar para mudar a ordem, e o botão direito tem o resto. */
export function TabBar({ center, groups, current, active, machines, colors, onClose, onRename }: Props): ReactNode {
  const [menu, setMenu] = useState<{ group: string; at: Point }>();
  const [dragged, setDragged] = useState<string>();
  const [over, setOver] = useState<number>();
  const opened = useRef<HTMLDivElement>(null);
  useEffect(() => { void opened.current?.scrollIntoView({ block: "nearest", inline: "nearest" }); }, [current, groups.length]);
  /** A que manda na aba: a que está em uso ou, nas outras, a primeira. */
  const leaderOf = ({ tabs }: TerminalGroup) => tabs.find(({ id }) => id === active) ?? tabs[0]!;
  const strip = useRef<HTMLDivElement>(null);
  /** Pela janela toda: um ponteiro rápido sai da aba antes de andar o bastante. No toque, arrastar rola as abas. */
  const onPointerDown = (event: PointerEvent, id: string) => {
    if (event.button !== 0 || event.pointerType !== "mouse") return;
    const from = event.clientX;
    let to: number | undefined;
    const move = ({ clientX }: globalThis.PointerEvent) => {
      if (to === undefined && Math.abs(clientX - from) < DRAG_FROM) return;
      const all = [...strip.current!.querySelectorAll(".term-tab")].map((tab) => tab.getBoundingClientRect());
      const found = all.findIndex(({ right }) => clientX < right);
      to = found < 0 ? all.length - 1 : found;
      setDragged(id);
      setOver(to);
    };
    const stop = ({ type }: Event) => {
      removeEventListener("pointermove", move);
      removeEventListener("pointerup", stop);
      removeEventListener("pointercancel", stop);
      setDragged(undefined);
      setOver(undefined);
      if (to === undefined || type !== "pointerup") return;
      center.moveGroup(id, to);
      refocus();
    };
    addEventListener("pointermove", move);
    addEventListener("pointerup", stop);
    addEventListener("pointercancel", stop);
  };
  const refocus = () => { const { active: id } = center.getSnapshot(); if (id) center.focus(id); };
  const target = groups.findIndex(({ id }) => id === menu?.group);
  const chosen = groups[target];

  return (
    <div ref={strip} className="term-tabs" onWheel={(e) => { if (!e.ctrlKey) e.currentTarget.scrollLeft += e.deltaY; }}>
      {groups.map((group, i) => {
        const { id, tabs } = group;
        const leader = leaderOf(group);
        const isActive = id === current;
        const name = nameOf(leader, machines);
        const where = shortWhere(leader);
        const worst = tabs.find(({ state }) => state !== "open");
        const from = groups.findIndex((other) => other.id === dragged);
        return (
          <div key={id} ref={isActive ? opened : undefined} className="term-tab" data-active={isActive || undefined} data-dragged={id === dragged || undefined} data-drop={dragged && over === i && from !== i ? (from < i ? "after" : "before") : undefined}
            style={{ "--server": colors.get(leader.machineId) } as CSSProperties}
            onPointerDown={(e) => onPointerDown(e, id)}
            onAuxClick={(e) => { if (e.button === 1) onClose(tabs); }}
            onContextMenu={(e) => { e.preventDefault(); setMenu({ group: id, at: { x: e.clientX, y: e.clientY } }); }}>
            <button type="button" aria-pressed={isActive} title={tabs.map((tab) => [nameOf(tab, machines), whereOf(tab)].filter(Boolean).join(": ")).join("\n")} onClick={() => center.selectGroup(id)} onDoubleClick={() => onRename(leader)}>
              {worst ? <span className="status" data-kind={KINDS[worst.state]}><i aria-hidden="true" /></span> : <Icon name={tabs.some(({ bell }) => bell) ? "alerts" : "terminal"} />}
              <b>{name}</b>
              {where && where !== name && <small>{where}</small>}
              {tabs.length > 1 && <span className="term-count" title={`${tabs.length} terminais nesta aba`}>{tabs.length}</span>}
              {tabs.some(({ news }) => news) && <i className="term-news" title="Tem algo novo"><span className="sr-only">, com algo novo</span></i>}
            </button>
            <button type="button" className="icon-button" aria-label={`Fechar o terminal de ${name}`} title="Fechar" onClick={() => onClose(tabs)}><Icon name="close" /></button>
          </div>
        );
      })}
      {menu && chosen && (
        <ContextMenu at={menu.at} onClose={() => { setMenu(undefined); refocus(); }} items={[
          { label: "Renomear", icon: "edit", onSelect: () => onRename(leaderOf(chosen)) },
          { label: "Dividir ao lado", icon: "split", disabled: chosen.tabs.length >= MAX_PANES, onSelect: () => center.split(leaderOf(chosen).id) },
          { label: "Dividir embaixo", icon: "split-down", disabled: chosen.tabs.length >= MAX_PANES, onSelect: () => center.split(leaderOf(chosen).id, "column") },
          groups.length > 1 && { label: "Mover para a esquerda", icon: "left", apart: true, disabled: target === 0, onSelect: () => center.moveGroup(chosen.id, target - 1) },
          groups.length > 1 && { label: "Mover para a direita", icon: "right", disabled: target === groups.length - 1, onSelect: () => center.moveGroup(chosen.id, target + 1) },
          { label: "Fechar", icon: "close", apart: true, onSelect: () => onClose(chosen.tabs) },
          groups.length > 1 && { label: "Fechar as outras", icon: "close", onSelect: () => onClose(groups.filter(({ id }) => id !== chosen.id).flatMap(({ tabs }) => tabs)) },
        ]} />
      )}
    </div>
  );
}

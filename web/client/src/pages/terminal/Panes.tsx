import { useEffect, useRef, type CSSProperties, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import type { MachineInfo, UserInfo } from "@web/api.ts";
import { CodeField, Field, Form } from "@/components/Form.tsx";
import { Icon } from "@/components/Icon.tsx";
import { api } from "@/lib/api.ts";
import { isUnsafe } from "@/lib/browser.ts";
import { arrange, stacked, WHOLE, type Box, type Edge } from "@/lib/panes.ts";
import { useApi } from "@/lib/useApi.ts";
import { useMedia } from "@/lib/useMedia.ts";
import { nameOf, whereOf } from "./places.ts";
import { KINDS } from "./TabBar.tsx";
import type { TerminalCenter, TerminalGroup, TerminalTab } from "./TerminalCenter.ts";

const KEY_STEP = 0.03;
const part = (value: number): string => `${value * 100}%`;
const styleOf = ({ left, top, width, height }: Box): CSSProperties => ({ left: part(left), top: part(top), width: part(width), height: part(height) });

interface Props {
  center: TerminalCenter;
  group: TerminalGroup;
  active: string | undefined;
  zoomed: string | undefined;
  machines: MachineInfo[];
  onClose: (tab: TerminalTab) => void;
  /** O que fica por cima de um terminal, como a busca. */
  over: (tab: TerminalTab) => ReactNode;
}

/** Os terminais de uma aba. Mudar o tamanho não os recria: só o lugar de cada um muda. */
export function Panes({ center, group, active, zoomed, machines, onClose, over }: Props): ReactNode {
  const narrow = useMedia("(max-width: 860px)");
  const { boxes, edges } = arrange(group.layout);
  const places = narrow ? stacked(group.layout) : boxes;
  const alone = group.tabs.length < 2;
  // Sempre na mesma ordem na página: tirar um elemento do lugar perderia o foco.
  const tabs = group.tabs.toSorted((a, b) => (a.id < b.id ? -1 : 1));
  return (
    <div className="term-panes" data-alone={alone || undefined}>
      {tabs.map((tab) => {
        const isZoomed = tab.id === zoomed;
        const box = isZoomed ? WHOLE : places.get(tab.id)!;
        return (
          <Shell key={tab.id} center={center} tab={tab} name={nameOf(tab, machines)} active={tab.id === active} zoomed={isZoomed} hidden={zoomed !== undefined && !isZoomed}
            style={styleOf(box)} edge={{ left: box.left > 0, top: box.top > 0 }} onClose={alone ? undefined : () => onClose(tab)}>
            {over(tab)}
          </Shell>
        );
      })}
      {!narrow && zoomed === undefined && edges.map((edge) => <Grip key={edge.path} edge={edge} onShare={(share) => center.resize(group.id, edge.path, share)} onEven={() => center.even(group.id)} />)}
    </div>
  );
}

/** A borda entre dois lados. Dois cliques deixam todos iguais. */
function Grip({ edge: { way, share, box }, onShare, onEven }: { edge: Edge; onShare: (share: number) => void; onEven: () => void }): ReactNode {
  const isRow = way === "row";
  const onPointerMove = (event: PointerEvent<HTMLElement>) => {
    if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
    const { left, top, width, height } = event.currentTarget.parentElement!.getBoundingClientRect();
    onShare(isRow ? ((event.clientX - left) / width - box.left) / box.width : ((event.clientY - top) / height - box.top) / box.height);
  };
  const onKeyDown = (event: KeyboardEvent) => {
    const [less, more] = isRow ? ["ArrowLeft", "ArrowRight"] : ["ArrowUp", "ArrowDown"];
    const step = event.key === less ? -KEY_STEP : event.key === more ? KEY_STEP : 0;
    if (!step) return;
    event.preventDefault();
    onShare(share + step);
  };
  return (
    <div className="term-split" data-way={way} role="separator" aria-orientation={isRow ? "vertical" : "horizontal"} aria-label="Tamanho dos terminais" aria-valuenow={Math.round(share * 100)} aria-valuemin={10} aria-valuemax={90} tabIndex={0}
      title="Arraste para mudar o tamanho. Dois cliques deixam todos iguais."
      style={isRow ? { left: part(box.left + box.width * share), top: part(box.top), height: part(box.height) } : { top: part(box.top + box.height * share), left: part(box.left), width: part(box.width) }}
      // Quem arrasta continua digitando onde estava.
      onMouseDown={(e) => e.preventDefault()} onPointerDown={(e) => e.currentTarget.setPointerCapture(e.pointerId)} onPointerMove={onPointerMove} onDoubleClick={onEven} onKeyDown={onKeyDown} />
  );
}

interface ShellProps {
  center: TerminalCenter;
  tab: TerminalTab;
  name: string;
  /** Recebe o que se digita. */
  active: boolean;
  zoomed: boolean;
  /** Outro ocupa a aba toda. */
  hidden: boolean;
  style: CSSProperties;
  /** Os lados em que há um vizinho. */
  edge: { left: boolean; top: boolean };
  /** Só com outros ao lado: sozinho, quem fecha é a aba. */
  onClose?: () => void;
  children: ReactNode;
}

function Shell({ center, tab, name, active, zoomed, hidden, style, edge, onClose, children }: ShellProps): ReactNode {
  const place = useRef<HTMLDivElement>(null);
  useEffect(() => center.show(tab.id, place.current!), [center, tab.id]);
  // Depois da senha, o que se digita já vai para o shell.
  useEffect(() => {
    if (tab.state === "open" && center.getSnapshot().active === tab.id) center.focus(tab.id);
  }, [center, tab.id, tab.state]);
  return (
    <section className="term-pane" data-active={active || undefined} data-left={edge.left || undefined} data-top={edge.top || undefined} hidden={hidden} style={style} aria-label={`Terminal de ${name}`} onPointerDown={() => { if (!active) center.select(tab.id); }}>
      {onClose && (
        <header onDoubleClick={(e) => { if (!(e.target as Element).closest("button")) center.zoom(tab.id); }}>
          {tab.state !== "open" && <span className="status" data-kind={KINDS[tab.state]}><i aria-hidden="true" /></span>}
          <b>{name}</b><span>{whereOf(tab)}</span>
          <button type="button" className="icon-button" aria-label={zoomed ? "Voltar ao tamanho de antes" : `Ampliar ${name}`} title={`${zoomed ? "Voltar ao tamanho de antes" : "Ampliar"} (Ctrl Shift Enter)`} aria-pressed={zoomed} onClick={() => center.zoom(tab.id)}><Icon name="zoom" /></button>
          <button type="button" className="icon-button" aria-label={`Fechar ${name}`} title="Fechar" onClick={onClose}><Icon name="close" /></button>
        </header>
      )}
      <div className="term-body">
        <div className="term-place" ref={place} inert={tab.state === "locked" || tab.state === "ended"} />
        {children}
        {tab.away && tab.state !== "locked" && tab.state !== "ended" && <button type="button" className="term-end" data-news={tab.away === "news" || undefined} onClick={() => center.screen(tab.id)?.toEnd()}><Icon name="down" />{tab.away === "news" ? "Apareceu mais embaixo" : "Ir para o fim"}</button>}
        {tab.state === "locked" && <div className="term-cover">{active ? <Unlock center={center} /> : <p>Esperando a senha.</p>}</div>}
        {tab.state === "ended" && (
          <div className="term-cover" role="alert">
            <div className="term-card"><h2>Terminal encerrado</h2><p>{tab.problem}</p><div className="buttons"><button type="button" className="primary" onClick={() => center.again(tab.id)}>Abrir outro</button><button type="button" onClick={() => center.close(tab.id)}>Fechar</button></div></div>
          </div>
        )}
      </div>
    </section>
  );
}

/** Quem achou o navegador aberto não chega ao servidor: a senha é pedida de novo. */
function Unlock({ center }: { center: TerminalCenter }): ReactNode {
  const user = useApi<UserInfo>("/api/account").data;
  if (!user) return null;
  return (
    <div className="term-card">
      <h2><Icon name="key" />Confirme que é você</h2>
      <p>O terminal dá acesso ao servidor inteiro. Depois de 30 minutos sem digitar, a senha é pedida de novo.</p>
      {isUnsafe && <p className="term-warning"><Icon name="issues" />Este painel está sem https: a senha e o que você digitar passam abertos pela rede.</p>}
      <Form submit="Abrir o terminal" onSubmit={async (fields) => { await api("POST", "/api/terminal/unlock", fields); center.unlocked(); }}>
        <Field label="Sua senha" name="password" type="password" autoComplete="current-password" autoFocus />
        {user.twoFactor && <CodeField waits />}
      </Form>
    </div>
  );
}

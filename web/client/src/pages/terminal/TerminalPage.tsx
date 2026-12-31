import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, type ReactNode } from "react";
import { Dialog } from "@/components/Dialog.tsx";
import { Field, Form } from "@/components/Form.tsx";
import { Icon } from "@/components/Icon.tsx";
import { ContextMenu, Menu, type MenuItems } from "@/components/Menu.tsx";
import { copyText, readCopied } from "@/lib/copy.ts";
import { chromeOf, THEMES } from "@/lib/terminalLook.ts";
import { usePanel } from "@/live/PanelContext.ts";
import { CommandPicker } from "./CommandPicker.tsx";
import { FindBar } from "./FindBar.tsx";
import { Launcher, OpenDialog } from "./Launcher.tsx";
import { LookPanel } from "./LookPanel.tsx";
import { Panes } from "./Panes.tsx";
import { canOpen, colorsOf, nameOf } from "./places.ts";
import type { Point } from "./Screen.ts";
import { StatusBar } from "./StatusBar.tsx";
import { TabBar } from "./TabBar.tsx";
import { MAX_PANES, type TerminalCenter, type TerminalTab } from "./TerminalCenter.ts";

/** Só aparecem no toque ou em uma janela estreita. */
const KEYS: Array<[label: string, key: string, name?: string]> = [
  ["Esc", "\x1b"], ["Tab", "\t"], ["^C", "\x03", "Ctrl C, interromper"],
  ["←", "\x1b[D", "Esquerda"], ["↑", "\x1b[A", "Cima"], ["↓", "\x1b[B", "Baixo"], ["→", "\x1b[C", "Direita"], ["/", "/", "Barra"], ["|", "|", "Barra vertical"], ["-", "-", "Hífen"],
];

interface Props {
  center: TerminalCenter;
  /** Está embaixo de outra tela. Esconde sem fechar nada. */
  onHide?: () => void;
}

/** O terminal dos servidores. Cada aba tem um shell, ou vários dividindo o espaço. */
export function TerminalPage({ center, onHide }: Props): ReactNode {
  const { machines, confirm, notify, fail } = usePanel();
  const { groups, tabs, active, zoomed, ctrl, together, look } = useSyncExternalStore(center.subscribe, center.getSnapshot);
  const page = useRef<HTMLDivElement>(null);
  const [full, setFull] = useState(false);
  const [finding, setFinding] = useState<string>();
  const [dialog, setDialog] = useState<"commands" | "open">();
  const [dressing, setDressing] = useState(false);
  const [menu, setMenu] = useState<{ id: string; at: Point }>();
  const [renaming, setRenaming] = useState<TerminalTab>();
  const theme = THEMES[look.theme];
  const chrome = useMemo(() => ({ ...chromeOf(theme), colorScheme: theme.light ? "light" : "dark" }) as CSSProperties, [theme]);
  const colors = useMemo(() => colorsOf(machines, theme), [machines, theme]);
  const current = tabs.find((tab) => tab.id === active);
  const group = groups.find(({ id }) => id === current?.group);
  const isTogether = group !== undefined && together === group.id;
  const canSplit = group !== undefined && group.tabs.length < MAX_PANES;
  const isSplit = group !== undefined && group.tabs.length > 1;
  const isZoomed = current !== undefined && zoomed === current.id;

  useEffect(() => {
    const onChange = () => setFull(document.fullscreenElement === page.current);
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, []);
  useEffect(() => {
    center.onShortcut = (shortcut) => {
      const id = center.getSnapshot().active;
      if (!id) return;
      if (typeof shortcut === "number") return center.selectNumber(shortcut);
      switch (shortcut) {
        case "find": return setFinding(id);
        case "split": return center.split(id);
        case "split-down": return center.split(id, "column");
        case "zoom": return center.zoom(id);
        case "commands": case "open": return setDialog(shortcut);
        case "bigger": return center.resizeFont(1);
        case "smaller": return center.resizeFont(-1);
        case "usual": return center.resizeFont();
        default: return center.move(shortcut);
      }
    };
    center.onMenu = (id, at) => setMenu({ id, at });
    return () => {
      center.onShortcut = () => undefined;
      center.onMenu = () => undefined;
    };
  }, [center]);

  // O de agora, e não o de quando a janela abriu: escolher um lugar abre outro terminal.
  const focus = () => { const id = center.getSnapshot().active; if (id) center.focus(id); };
  const closeDialog = () => { setDialog(undefined); setTimeout(focus); };
  const close = async (closing: TerminalTab[]) => {
    const running = closing.filter(({ state }) => state === "open" || state === "waiting");
    const title = closing.length > 1 ? `Fechar ${closing.length} terminais?` : `Fechar o terminal de ${nameOf(closing[0]!, machines)}?`;
    if (running.length && !(await confirm({ title, text: "O que estiver rodando é encerrado. Os apps do PMX continuam.", button: closing.length > 1 ? "Fechar todos" : "Fechar terminal" }))) return;
    for (const { id } of closing) center.close(id);
  };
  const copy = async (text: string) => {
    if (await copyText(text)) notify("Copiado");
    else fail("O navegador não deixou copiar.");
  };
  const paste = async (id: string) => {
    const text = await readCopied();
    if (text) center.screen(id)?.pasteSafely(text);
    else if (text === undefined) fail("O navegador não deixou ler o que está copiado. Use Ctrl V.");
  };
  const save = (tab: TerminalTab) => {
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([center.screen(tab.id)!.text()], { type: "text/plain" }));
    link.download = `terminal-${nameOf(tab, machines).replace(/[^\p{L}\p{N}._-]+/gu, "-")}.txt`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
  };

  const splitItems: MenuItems = current ? [
    { label: "Dividir ao lado", icon: "split", keys: "Ctrl Shift D", apart: true, disabled: !canSplit, onSelect: () => center.split(current.id) },
    { label: "Dividir embaixo", icon: "split-down", keys: "Ctrl Shift E", disabled: !canSplit, onSelect: () => center.split(current.id, "column") },
    isSplit && { label: isZoomed ? "Voltar ao tamanho de antes" : "Ampliar este", icon: "zoom", keys: "Ctrl Shift Enter", onSelect: () => center.zoom(current.id) },
    isSplit && { label: "Igualar os tamanhos", icon: "even", onSelect: () => { center.even(current.group); focus(); } },
    isSplit && { label: isTogether ? "Parar de digitar em todos" : "Digitar em todos desta aba", icon: "users", onSelect: () => { center.typeTogether(isTogether ? undefined : current.group); focus(); } },
  ] : [];
  /** O menu de cima e o do botão direito dividem o que serve aos dois. */
  const itemsOf = (tab: TerminalTab): MenuItems => [
    { label: "Copiar tudo", icon: "copy", apart: true, onSelect: () => void copy(center.screen(tab.id)!.text()) },
    { label: "Baixar como texto", icon: "download", onSelect: () => save(tab) },
    { label: "Limpar a tela", icon: "trash", onSelect: () => center.screen(tab.id)?.clear() },
  ];

  return (
    <div className="term-page" data-look={look.theme} ref={page} style={chrome}>
      <header className="term-bar">
        <h1 className="sr-only">Terminal</h1>
        <TabBar center={center} groups={groups} current={group?.id} active={active} machines={machines} colors={colors} onClose={(closing) => void close(closing)} onRename={setRenaming} />
        {current && (
          <div className="term-new">
            <button type="button" className="icon-button" disabled={!machines.some((m) => m.id === current.machineId && canOpen(m))} aria-label="Abrir outro neste servidor" title="Abrir outro neste servidor" onClick={() => center.open(current.machineId)}><Icon name="plus" /></button>
            <button type="button" className="icon-button" aria-label="Escolher onde abrir" title="Escolher o servidor ou o projeto (Ctrl Shift O)" onClick={() => setDialog("open")}><Icon name="chevron" /></button>
          </div>
        )}
        <div className="term-tools">
          {current && (
            <>
              <button type="button" className="icon-button term-wide" disabled={!canSplit} aria-label="Dividir ao lado" title="Dividir ao lado (Ctrl Shift D)" onClick={() => center.split(current.id)}><Icon name="split" /></button>
              <button type="button" className="icon-button term-wide" disabled={!canSplit} aria-label="Dividir embaixo" title="Dividir embaixo (Ctrl Shift E)" onClick={() => center.split(current.id, "column")}><Icon name="split-down" /></button>
              <button type="button" className="icon-button" aria-label="Buscar no terminal" title="Buscar (Ctrl Shift F)" aria-pressed={finding === current.id} onClick={() => setFinding(finding === current.id ? undefined : current.id)}><Icon name="search" /></button>
              <button type="button" className="icon-button" aria-label="Comandos salvos" title="Comandos salvos (Ctrl Shift S)" onClick={() => setDialog("commands")}><Icon name="archive" /></button>
              <Menu label="Mais ações do terminal" items={[{ label: "Renomear", icon: "edit", onSelect: () => setRenaming(current) }, ...splitItems, ...itemsOf(current)]} />
              <i className="term-gap term-wide" aria-hidden="true" />
            </>
          )}
          <button type="button" className="icon-button" aria-label="Aparência" title="Tema, letra e cursor" aria-pressed={dressing} onClick={() => setDressing(!dressing)}><Icon name="palette" /></button>
          {onHide && <a className="icon-button" href="/terminal" aria-label="Abrir em uma tela só para ele" title="Abrir em uma tela só para ele"><Icon name="expand" /></a>}
          {onHide && <button type="button" className="icon-button" aria-label="Esconder o terminal" title="Esconder. O que está rodando continua." onClick={onHide}><Icon name="chevron" /></button>}
          {!onHide && <button type="button" className="icon-button term-wide" aria-label={full ? "Sair da tela cheia" : "Tela cheia"} title={full ? "Sair da tela cheia" : "Tela cheia"} onClick={() => void (full ? document.exitFullscreen() : page.current!.requestFullscreen())}><Icon name="expand" /></button>}
        </div>
      </header>
      {isTogether && <p className="term-together" role="status">O que você digitar vai para os {group.tabs.length} terminais desta aba. <button type="button" className="link-button" onClick={() => { center.typeTogether(undefined); focus(); }}>Parar</button></p>}
      <div className="term-main">
        {current && group ? (
          <div className="term-work">
            <Panes key={group.id} center={center} group={group} active={active} zoomed={group.tabs.some(({ id }) => id === zoomed) ? zoomed : undefined} machines={machines} onClose={(tab) => void close([tab])}
              over={(tab) => finding === tab.id && <FindBar center={center} id={tab.id} onClose={() => setFinding(undefined)} />} />
            {/* O preventDefault mantém o teclado do celular aberto. */}
            <div className="term-keys" role="group" aria-label="Teclas" onPointerDown={(e) => e.preventDefault()} onMouseDown={(e) => e.preventDefault()}>
              <button type="button" aria-pressed={ctrl} title="Vale para a próxima letra" onClick={() => center.holdCtrl(!ctrl)}>Ctrl</button>
              {KEYS.map(([label, key, name]) => <button key={label} type="button" aria-label={name} onClick={() => center.screen(current.id)?.press(key)}>{label}</button>)}
              <button type="button" onClick={() => void paste(current.id)}>Colar</button>
            </div>
          </div>
        ) : <Launcher center={center} colors={colors} />}
        {dressing && <LookPanel look={look} onChange={(changes) => center.setLook(changes)} onClose={() => { setDressing(false); focus(); }} />}
      </div>
      {current && <StatusBar center={center} tab={current} machine={machines.find(({ id }) => id === current.machineId)} color={colors.get(current.machineId)} look={look} onLook={() => setDressing(!dressing)} />}
      {/* Se o terminal acabar com o menu aberto, ele não passa a valer para o vizinho. */}
      {menu && current?.id === menu.id && (
        <ContextMenu at={menu.at} onClose={() => { setMenu(undefined); focus(); }} items={[
          { label: "Copiar", icon: "copy", keys: "Ctrl C", disabled: !center.screen(current.id)?.selection(), onSelect: () => void copy(center.screen(current.id)!.selection()) },
          { label: "Colar", icon: "paste", keys: "Ctrl V", onSelect: () => void paste(current.id) },
          { label: "Selecionar tudo", icon: "check", onSelect: () => center.screen(current.id)?.selectAll() },
          { label: "Buscar", icon: "search", keys: "Ctrl Shift F", onSelect: () => setFinding(current.id) },
          { label: "Comandos salvos", icon: "archive", keys: "Ctrl Shift S", onSelect: () => setDialog("commands") },
          ...splitItems, ...itemsOf(current),
          { label: "Fechar", icon: "close", apart: true, onSelect: () => void close([current]) },
        ]} />
      )}
      {dialog === "commands" && current && <CommandPicker onPick={(command) => setTimeout(() => center.screen(current.id)?.paste(command))} onClose={closeDialog} />}
      {dialog === "open" && <OpenDialog center={center} colors={colors} onClose={closeDialog} />}
      {renaming && (
        <Dialog title="Renomear terminal" onClose={() => setRenaming(undefined)}>
          <Form submit="Renomear" onSubmit={async ({ name }) => { center.rename(renaming.id, name!.trim()); setRenaming(undefined); }}>
            <Field label="Nome" name="name" maxLength={40} autoComplete="off" autoFocus defaultValue={nameOf(renaming, machines)} />
          </Form>
        </Dialog>
      )}
    </div>
  );
}

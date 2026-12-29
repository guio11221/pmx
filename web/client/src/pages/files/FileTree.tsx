import { useEffect, useReducer, useRef, useState, type CSSProperties, type DragEvent, type KeyboardEvent, type ReactNode } from "react";
import type { FileEntry, FileList, GitFile } from "@pmx/link.ts";
import { Icon } from "@/components/Icon.tsx";
import { Menu, type MenuItem } from "@/components/Menu.tsx";
import { drafts, joinPath, sortEntries, splitPath } from "@/lib/files.ts";
import { fileId, isUnder } from "@/lib/openFiles.ts";
import { filesPath } from "@/lib/route.ts";
import { FileIcon } from "./FileIcon.tsx";

/** O caminho que está sendo arrastado. */
const DRAGGED = "application/x-pmx-path";
/** As letras que os editores usam. */
const LETTERS: Record<GitFile["state"], string> = { changed: "M", new: "N", deleted: "D", conflict: "!" };
const STATES: Record<GitFile["state"], string> = { changed: "mudou", new: "novo", deleted: "apagado", conflict: "em conflito" };

/** As pastas abertas em cada máquina. Vivem até a página recarregar. */
const opened = new Map<string, Set<string>>();

/** Fecha todas as pastas do projeto. */
export function collapseTree(machineId: string, root: string): void {
  for (const folder of opened.get(machineId) ?? []) if (isUnder(folder, root)) opened.get(machineId)!.delete(folder);
}

interface Props {
  machineId: string;
  root: string;
  lists: Record<string, FileList>;
  /** Por que uma pasta não abriu. */
  problems: Record<string, string>;
  /** Lê a pasta, se ainda não foi lida. */
  onNeed: (folder: string) => void;
  /** Lê de novo: pode ter mudado no servidor. */
  onOpen: (folder: string) => void;
  /** O arquivo aberto ou, sem um, a pasta. */
  current: string;
  /** O que mudou desde o último commit. */
  marks: ReadonlyMap<string, GitFile["state"]>;
  onRename: (folder: string, entry: FileEntry) => void;
  onRemove: (folder: string, entry: FileEntry) => void;
  /** Ausente em um PMX antigo, que não move. */
  onMove?: (from: string, folder: string) => void;
  onUpload: (folder: string, items: DataTransferItemList) => void;
  menuOf: (folder: string, entry: FileEntry) => Array<MenuItem | false>;
}

/** O projeto inteiro em árvore. Cada pasta só é lida quando alguém a abre. */
export function FileTree({ machineId, root, lists, problems, onNeed, onOpen, current, marks, onRename, onRemove, onMove, onUpload, menuOf }: Props): ReactNode {
  const tree = useRef<HTMLUListElement>(null);
  const [target, setTarget] = useState<string>();
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  if (!opened.has(machineId)) opened.set(machineId, new Set());
  const open = opened.get(machineId)!;
  // As pastas em volta do arquivo aberto, para ele aparecer.
  useEffect(() => {
    onNeed(root);
    for (let folder = splitPath(current).folder; folder !== root && isUnder(folder, root); folder = splitPath(folder).folder) open.add(folder);
    for (const folder of open) if (isUnder(folder, root)) onNeed(folder);
    redraw();
  }, [machineId, root, current]);
  useEffect(() => { tree.current?.querySelector("[aria-current]")?.scrollIntoView({ block: "nearest" }); }, [current, lists[splitPath(current).folder] === undefined]);

  const toggle = (folder: string) => {
    if (!open.delete(folder)) { open.add(folder); onOpen(folder); }
    redraw();
  };
  const onKeyDown = (event: KeyboardEvent) => {
    const items = [...tree.current!.querySelectorAll<HTMLElement>("[data-item]")];
    const at = items.indexOf(document.activeElement as HTMLElement);
    if (at < 0) return;
    const { path } = items[at]!.dataset;
    if ((event.key === "F2" || event.key === "Delete") && path) {
      const { folder, name } = splitPath(path);
      const entry = lists[folder]?.entries.find((e) => e.name === name);
      if (!entry) return;
      event.preventDefault();
      return event.key === "F2" ? onRename(folder, entry) : onRemove(folder, entry);
    }
    const expanded = items[at]!.getAttribute("aria-expanded");
    if (event.key === "ArrowDown") items[at + 1]?.focus();
    else if (event.key === "ArrowUp") items[at - 1]?.focus();
    else if ((event.key === "ArrowRight" && expanded === "false") || (event.key === "ArrowLeft" && expanded === "true")) items[at]!.click();
    else if (event.key === "ArrowLeft") items[at]!.closest("ul")?.parentElement?.querySelector<HTMLElement>("[data-item]")?.focus();
    else return;
    event.preventDefault();
  };
  /** Soltar em uma pasta leva para dentro dela, e em um arquivo, para junto dele. */
  const dropOn = (folder: string) => ({
    onDragOver: (event: DragEvent) => {
      const { types } = event.dataTransfer;
      if (!types.includes("Files") && !(onMove && types.includes(DRAGGED))) return;
      event.preventDefault();
      event.stopPropagation();
      setTarget(folder);
    },
    onDrop: (event: DragEvent) => {
      event.preventDefault();
      event.stopPropagation();
      setTarget(undefined);
      const from = event.dataTransfer.getData(DRAGGED);
      if (!from) return onUpload(folder, event.dataTransfer.items);
      if (splitPath(from).folder !== folder && !isUnder(folder, from)) onMove?.(from, folder);
    },
  });
  const branch = (folder: string, depth: number): ReactNode => {
    const list = lists[folder];
    const indent = { paddingLeft: 8 + depth * 12 };
    // O que o Git guarda para si só atrapalha aqui. Quem precisa vê a pasta como lista.
    const entries = list?.entries.filter((e) => e.name !== ".git") ?? [];
    const note = problems[folder] ?? (!list ? "Lendo…" : !entries.length ? "Vazia" : undefined);
    if (!list || note) return <li><span className={problems[folder] ? "tree-note bad" : "tree-note"} style={{ paddingLeft: indent.paddingLeft + 22 }}>{note}</span></li>;
    return sortEntries(entries).map((entry) => {
      const { name, kind } = entry;
      const path = joinPath(folder, name);
      const isOpen = open.has(path);
      const mark = marks.get(path);
      const item = { "data-item": true, "data-path": path, draggable: onMove !== undefined, onDragStart: (event: DragEvent) => { event.dataTransfer.clearData(); event.dataTransfer.setData(DRAGGED, path); event.dataTransfer.effectAllowed = "move"; } };
      const icon = <FileIcon name={name} folder={kind === "folder"} />;
      return (
        <li key={name}>
          <div className="tree-row" data-state={mark} data-target={(kind === "folder" && target === path) || undefined} {...dropOn(kind === "folder" ? path : folder)}>
            {kind === "folder" ? <button type="button" {...item} aria-expanded={isOpen} style={indent} onClick={() => toggle(path)}><span className="tree-arrow"><Icon name="down" /></span>{icon}<span>{name}</span></button>
              : kind === "file" ? <a {...item} href={filesPath(machineId, folder, name)} aria-current={path === current ? "page" : undefined} style={indent}><span className="tree-arrow" />{icon}<span>{name}</span>{drafts.has(fileId(machineId, path)) && <i title="Não salvo" />}{mark && <><small aria-hidden="true">{LETTERS[mark]}</small><span className="sr-only">, {STATES[mark]}</span></>}</a>
              : <span className="muted" style={indent}><span className="tree-arrow" />{icon}<span>{name}</span></span>}
            <Menu label={`Mais ações para ${name}`} items={menuOf(folder, entry)} />
          </div>
          {isOpen && kind === "folder" && <ul style={{ "--guide": `${15 + depth * 12}px` } as CSSProperties}>{branch(path, depth + 1)}</ul>}
        </li>
      );
    });
  };
  return <ul ref={tree} className="file-tree" aria-label={`Arquivos de ${splitPath(root).name || root}`} onKeyDown={onKeyDown} data-target={target === root || undefined} onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setTarget(undefined); }} onDragEnd={() => setTarget(undefined)} {...dropOn(root)}>{branch(root, 0)}</ul>;
}

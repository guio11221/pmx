import { useEffect, useReducer, useRef, type KeyboardEvent, type ReactNode } from "react";
import type { FileEntry, FileList } from "@pmx/link.ts";
import { Icon } from "@/components/Icon.tsx";
import { Menu, type MenuItem } from "@/components/Menu.tsx";
import { iconOf, kindOf } from "@/lib/fileKinds.ts";
import { drafts, joinPath, sortEntries, splitPath } from "@/lib/files.ts";
import { fileId, isUnder } from "@/lib/openFiles.ts";
import { filesPath } from "@/lib/route.ts";

/** As pastas abertas em cada máquina. Vivem até a página recarregar. */
const opened = new Map<string, Set<string>>();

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
  current: string;
  menuOf: (folder: string, entry: FileEntry) => Array<MenuItem | false>;
}

/** O projeto inteiro em árvore. Cada pasta só é lida quando alguém a abre. */
export function FileTree({ machineId, root, lists, problems, onNeed, onOpen, current, menuOf }: Props): ReactNode {
  const tree = useRef<HTMLUListElement>(null);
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
    const expanded = items[at]!.getAttribute("aria-expanded");
    if (event.key === "ArrowDown") items[at + 1]?.focus();
    else if (event.key === "ArrowUp") items[at - 1]?.focus();
    else if ((event.key === "ArrowRight" && expanded === "false") || (event.key === "ArrowLeft" && expanded === "true")) items[at]!.click();
    else if (event.key === "ArrowLeft") items[at]!.closest("ul")?.parentElement?.querySelector<HTMLElement>("[data-item]")?.focus();
    else return;
    event.preventDefault();
  };
  const branch = (folder: string, depth: number): ReactNode => {
    const list = lists[folder];
    const indent = { paddingLeft: 8 + depth * 14 };
    const note = problems[folder] ?? (!list ? "Lendo…" : !list.entries.length ? "Vazia" : undefined);
    if (!list || note) return <li><span className={problems[folder] ? "tree-note bad" : "tree-note"} style={{ paddingLeft: indent.paddingLeft + 22 }}>{note}</span></li>;
    return sortEntries(list.entries).map((entry) => {
      const { name, kind } = entry;
      const path = joinPath(folder, name);
      const isOpen = open.has(path);
      const icon = <span className="file-icon" data-kind={kind === "folder" ? "folder" : kindOf(name)}><Icon name={kind === "folder" ? "folder" : iconOf(name)} /></span>;
      return (
        <li key={name}>
          <div className="tree-row">
            {kind === "folder" ? <button type="button" data-item aria-expanded={isOpen} style={indent} onClick={() => toggle(path)}><span className="tree-arrow"><Icon name="down" /></span>{icon}<span>{name}</span></button>
              : kind === "file" ? <a data-item href={filesPath(machineId, folder, name)} aria-current={path === current ? "page" : undefined} style={indent}><span className="tree-arrow" />{icon}<span>{name}</span>{drafts.has(fileId(machineId, path)) && <i title="Não salvo" />}</a>
              : <span className="muted" style={indent}><span className="tree-arrow" />{icon}<span>{name}</span></span>}
            <Menu label={`Mais ações para ${name}`} items={menuOf(folder, entry)} />
          </div>
          {isOpen && kind === "folder" && <ul>{branch(path, depth + 1)}</ul>}
        </li>
      );
    });
  };
  return <ul ref={tree} className="file-tree" aria-label={`Arquivos de ${splitPath(root).name || root}`} onKeyDown={onKeyDown}>{branch(root, 0)}</ul>;
}

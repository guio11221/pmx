import { useEffect, useState, type ReactNode } from "react";
import type { FileEntry, FileList } from "@pmx/link.ts";
import { Icon } from "@/components/Icon.tsx";
import { Menu, type MenuItem } from "@/components/Menu.tsx";
import { Empty, Waiting } from "@/components/Panel.tsx";
import { bytes, drafts, joinPath, sortEntries, splitPath, type SortBy } from "@/lib/files.ts";
import { ago, dateTime } from "@/lib/format.ts";
import { fileId } from "@/lib/openFiles.ts";
import { filesPath } from "@/lib/route.ts";
import { useSaved } from "@/lib/saved.ts";
import { FileIcon } from "./FileIcon.tsx";

const COLUMNS: Array<{ by: SortBy; label: string }> = [{ by: "name", label: "Nome" }, { by: "bytes", label: "Tamanho" }, { by: "changedAt", label: "Mudou" }];
interface Order {
  by: SortBy;
  down: boolean;
}
const isOrder = (value: unknown): value is Order => typeof value === "object" && value !== null && COLUMNS.some(({ by }) => by === (value as Order).by);

interface Props {
  machineId: string;
  /** A pasta, mesmo antes de a lista chegar. */
  here: string;
  list?: FileList;
  problem?: string;
  /** A pasta de cima. Ausente na raiz do projeto, de onde não se sai por aqui. */
  up?: string;
  /** Os botões da pasta, quando a árvore não está à vista para mostrá-los. */
  tools?: ReactNode;
  menuOf: (folder: string, entry: FileEntry) => Array<MenuItem | false>;
}

/** Uma pasta, com o tamanho e a data de cada item. Aparece quando não há um arquivo aberto. */
export function FolderList({ machineId, here, list, problem, up, tools, menuOf }: Props): ReactNode {
  const [filter, setFilter] = useState("");
  const [order, setOrder] = useSaved<Order>("pmx-files-order", { by: "name", down: false }, isOrder);
  useEffect(() => setFilter(""), [here]);
  const words = filter.trim().toLowerCase();
  const shown = list && sortEntries(list.entries, order.by, order.down).filter(({ name }) => name.toLowerCase().includes(words));
  return (
    <div className="file-list">
      <div className="file-list-head">
        <div className="file-list-bar"><label className="file-filter"><Icon name="search" /><input type="search" placeholder="Filtrar nesta pasta" aria-label="Filtrar nesta pasta" value={filter} onChange={(e) => setFilter(e.target.value)} /></label>{tools}</div>
        <div className="file-columns" role="group" aria-label="Ordenar">
          {COLUMNS.map(({ by, label }) => <button key={by} type="button" aria-pressed={order.by === by} title={`Ordenar por ${label.toLowerCase()}`} onClick={() => setOrder({ by, down: order.by === by ? !order.down : by !== "name" })}>{label}{order.by === by && <Icon name={order.down ? "down" : "up"} />}</button>)}
        </div>
      </div>
      {problem && <p className="problem" role="alert">{problem}</p>}
      {!shown ? !problem && <Waiting /> : (
        <ul>
          {up && !words && <li><a href={filesPath(machineId, up)}><span className="file-icon"><Icon name="up" /></span><span>Pasta de cima</span></a></li>}
          {shown.map((entry) => {
            const { name, kind, link, changedAt } = entry;
            const inside = <><FileIcon name={name} folder={kind === "folder"} /><span>{name}{link && <small>atalho</small>}{drafts.has(fileId(machineId, joinPath(here, name))) && <small className="unsaved">não salvo</small>}</span></>;
            return (
              <li key={name}>
                {kind === "other" ? <span className="muted">{inside}</span> : <a href={kind === "folder" ? filesPath(machineId, joinPath(here, name)) : filesPath(machineId, here, name)}>{inside}</a>}
                <small>{kind === "file" && bytes(entry.bytes)}</small>
                <time title={changedAt ? dateTime(changedAt) : undefined}>{changedAt > 0 && ago(changedAt)}</time>
                <Menu label={`Mais ações para ${name}`} items={menuOf(here, entry)} />
              </li>
            );
          })}
          {!shown.length && <li><Empty>{words ? "Nada com esse nome nesta pasta." : `${splitPath(here).name || "Esta pasta"} está vazia.`}</Empty></li>}
          {list.total > list.entries.length && <li><Empty>A pasta tem {list.total} itens. Aparecem os primeiros {list.entries.length}.</Empty></li>}
        </ul>
      )}
    </div>
  );
}

import type { ReactNode } from "react";
import type { GitStatus } from "@pmx/link.ts";
import { Icon, type IconName } from "@/components/Icon.tsx";
import { joinPath, splitPath } from "@/lib/files.ts";
import { FileIcon } from "./FileIcon.tsx";

export interface Start {
  icon: IconName;
  label: string;
  keys?: string;
  onSelect: () => void;
}
const MAX_CHANGED = 8;

/** O que aparece no lugar do código enquanto nada está aberto. */
export function Welcome({ name, server, place, starts, status, onOpen }: { name: string; server: string; place: string; starts: Start[]; status?: GitStatus; onOpen: (path: string) => void }): ReactNode {
  const changed = status?.files.filter((f) => f.state !== "deleted") ?? [];
  const fullPath = (file: string) => joinPath(status!.root!, status!.root!.includes("\\") ? file.replaceAll("/", "\\") : file);
  return (
    <div className="welcome">
      <div>
        <h2>{name}</h2>
        <p className="muted">{server}</p>
        <p className="muted">{place}</p>
        <div className="welcome-parts">
          <section aria-label="Começar">
            <h3>Começar</h3>
            <ul>{starts.map(({ icon, label, keys, onSelect }) => <li key={label}><button type="button" onClick={onSelect}><Icon name={icon} /><span>{label}</span>{keys && <kbd>{keys}</kbd>}</button></li>)}</ul>
          </section>
          {changed.length > 0 && (
            <section aria-label="Mudaram desde o último commit">
              <h3>Mudaram desde o último commit</h3>
              <ul>{changed.slice(0, MAX_CHANGED).map(({ path }) => <li key={path}><button type="button" title={path} onClick={() => onOpen(fullPath(path))}><FileIcon name={splitPath(path).name} /><span>{path.split("/").at(-1)}</span><small>{path.split("/").slice(0, -1).join("/")}</small></button></li>)}</ul>
            </section>
          )}
        </div>
      </div>
    </div>
  );
}

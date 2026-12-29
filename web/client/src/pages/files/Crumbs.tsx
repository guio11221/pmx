import { useEffect, useRef, type ReactNode } from "react";
import { splitPath } from "@/lib/files.ts";
import { crumbsIn } from "@/lib/projectRoot.ts";
import { filesPath } from "@/lib/route.ts";
import { FileIcon } from "./FileIcon.tsx";

/** Onde fica o que está aberto, embaixo das abas. Sem `path`, é a própria pasta. */
export function Crumbs({ machineId, project, folder, path }: { machineId: string; project?: string; folder: string; path?: string }): ReactNode {
  const list = useRef<HTMLElement>(null);
  // Sem espaço, o que importa é o fim do caminho.
  useEffect(() => { list.current!.scrollLeft = list.current!.scrollWidth; }, [folder, path]);
  return (
    <nav ref={list} className="crumbs" aria-label="Pasta">
      {crumbsIn(folder, project).map((crumb) => <a key={crumb.path} href={filesPath(machineId, crumb.path)}>{crumb.name}</a>)}
      {path && <span><FileIcon name={splitPath(path).name} />{splitPath(path).name}</span>}
    </nav>
  );
}

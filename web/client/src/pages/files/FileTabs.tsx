import { useEffect, useRef, type ReactNode } from "react";
import { Icon } from "@/components/Icon.tsx";
import { drafts, splitPath } from "@/lib/files.ts";
import { iconOf, kindOf } from "@/lib/fileKinds.ts";
import { fileId, openTabs } from "@/lib/openFiles.ts";
import { filesPath } from "@/lib/route.ts";

/** Os arquivos abertos neste projeto ou, fora de um, na máquina inteira. */
export function FileTabs({ machineId, project, current, onClose }: { machineId: string; project?: string; current?: string; onClose: (path: string) => void }): ReactNode {
  const paths = openTabs(machineId, project);
  const list = useRef<HTMLUListElement>(null);
  // As chaves importam: no Chrome novo, scrollIntoView devolve uma promessa, e o React a tomaria pela limpeza do efeito.
  useEffect(() => { list.current?.querySelector("[aria-current]")?.scrollIntoView({ block: "nearest", inline: "nearest" }); }, [current, paths.length]);
  if (!paths.length) return null;
  const names = paths.map((path) => splitPath(path).name);
  return (
    <ul ref={list} className="file-tabs" aria-label="Arquivos abertos">
      {paths.map((path) => {
        const { folder, name } = splitPath(path);
        const changed = drafts.has(fileId(machineId, path));
        return (
          <li key={path} data-changed={changed || undefined} onAuxClick={(e) => { if (e.button === 1) { e.preventDefault(); onClose(path); } }}>
            <a href={filesPath(machineId, folder, name)} aria-current={path === current ? "page" : undefined} title={path}>
              <span className="file-icon" data-kind={kindOf(name)}><Icon name={iconOf(name)} /></span>{name}
              {/* Dois index.ts abertos: a pasta diz qual é qual. */}
              {names.filter((n) => n === name).length > 1 && <small>{splitPath(folder).name}</small>}
              {changed && <span className="sr-only">, não salvo</span>}
            </a>
            <button type="button" className="icon-button" aria-label={`Fechar ${name}`} title="Fechar" onClick={() => onClose(path)}><Icon name="close" /></button>
          </li>
        );
      })}
    </ul>
  );
}

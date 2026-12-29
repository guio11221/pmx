import { useState, type ReactNode } from "react";
import { Empty } from "@/components/Panel.tsx";
import { Icon } from "@/components/Icon.tsx";
import type { ZipEntry } from "@/lib/documents/zip.ts";
import { iconOf, kindOf } from "@/lib/fileKinds.ts";
import { bytes } from "@/lib/files.ts";
import { plural } from "@/lib/format.ts";

const MAX_SHOWN = 2000;

/** O que há dentro de um .zip. */
export function ArchiveView({ entries }: { entries: ZipEntry[] }): ReactNode {
  const [filter, setFilter] = useState("");
  const words = filter.trim().toLowerCase();
  const found = entries.filter(({ name }) => name.toLowerCase().includes(words));
  return (
    <>
      <div className="doc-bar">
        <input type="search" placeholder="Filtrar" aria-label="Filtrar os arquivos do .zip" value={filter} onChange={(e) => setFilter(e.target.value)} />
        <span className="footer-gap" />
        <span>{plural(entries.length, "arquivo", "arquivos")}, {bytes(entries.reduce((sum, e) => sum + e.bytes, 0))} ao abrir</span>
      </div>
      <ul className="doc-archive">
        {found.slice(0, MAX_SHOWN).map(({ name, bytes: size }, i) => <li key={i}><span className="file-icon" data-kind={kindOf(name)}><Icon name={iconOf(name)} /></span><span>{name}</span><small>{bytes(size)}</small></li>)}
        {!found.length && <li><Empty>{words ? "Nada com esse nome." : "O arquivo está vazio."}</Empty></li>}
        {found.length > MAX_SHOWN && <li><Empty>Aparecem os primeiros {MAX_SHOWN}. Use o filtro para achar os outros.</Empty></li>}
      </ul>
    </>
  );
}

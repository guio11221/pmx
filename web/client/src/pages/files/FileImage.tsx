import { useEffect, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type { MachineInfo } from "@web/api.ts";
import { Icon } from "@/components/Icon.tsx";
import { Waiting } from "@/components/Panel.tsx";
import { bytes, readDataUrl, readWhole, splitPath } from "@/lib/files.ts";
import { usePanel } from "@/live/PanelContext.ts";

const MAX_IMAGE = 20 * 1024 * 1024;

/** Uma imagem, só para ver. */
export function FileImage({ machine, path, type, tabs, status, onDownload }: { machine: MachineInfo; path: string; type: string; tabs: ReactNode; status?: HTMLElement | null; onDownload: () => void }): ReactNode {
  const { askFile } = usePanel();
  const [image, setImage] = useState<{ url: string; bytes: number }>();
  const [size, setSize] = useState("");
  const [problem, setProblem] = useState<string>();
  useEffect(() => {
    let stale = false;
    readWhole(askFile, machine.id, path, () => undefined, MAX_IMAGE)
      .then(async (parts) => { const blob = new Blob(parts, { type }); return { url: await readDataUrl(blob), bytes: blob.size }; })
      .then((read) => !stale && setImage(read), (e: Error) => !stale && setProblem(e.message));
    return () => { stale = true; };
  }, [askFile, machine.id, path, type]);
  const name = splitPath(path).name;
  return (
    <section className="editor" aria-label={name}>
      <header>{tabs}<div className="editor-tools"><button type="button" onClick={onDownload}><Icon name="download" />Baixar</button></div></header>
      {!image ? <Waiting problem={problem} /> : <div className="file-image"><img src={image.url} alt={name} onLoad={({ currentTarget: i }) => setSize(`${i.naturalWidth} × ${i.naturalHeight}`)} onError={() => { setImage(undefined); setProblem("O navegador não conseguiu mostrar esta imagem. Baixe-a para ver."); }} /></div>}
      {image && status && createPortal(<><span>{size}</span><span>{bytes(image.bytes)}</span></>, status)}
    </section>
  );
}

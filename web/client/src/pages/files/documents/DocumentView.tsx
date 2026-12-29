import { lazy, Suspense, useEffect, useState, type ReactNode } from "react";
import type { MachineInfo } from "@web/api.ts";
import { Icon } from "@/components/Icon.tsx";
import { Empty, Waiting } from "@/components/Panel.tsx";
import type { ReaderKind, ReadResult } from "@/lib/documents/documents.worker.ts";
import { readDocument } from "@/lib/documents/read.ts";
import type { DocumentKind } from "@/lib/fileKinds.ts";
import { readWhole, splitPath } from "@/lib/files.ts";
import { usePanel } from "@/live/PanelContext.ts";
import { ArchiveView } from "./ArchiveView.tsx";
import { SheetView } from "./SheetView.tsx";
import { SlidesView } from "./SlidesView.tsx";

// As bibliotecas são grandes: só vêm quando alguém abre um documento desses.
const PdfView = lazy(() => import("./PdfView.tsx"));
const WordView = lazy(() => import("./WordView.tsx"));

const MAX_BYTES = 50 * 1024 * 1024;

interface Props {
  machine: MachineInfo;
  path: string;
  kind: DocumentKind;
  tabs: ReactNode;
  onDownload: () => void;
}

/** Um documento aberto só para ver. Nada dele fica no painel. */
export function DocumentView({ machine, path, kind, tabs, onDownload }: Props): ReactNode {
  const name = splitPath(path).name;
  return (
    <section className="editor" aria-label={name}>
      <header>{tabs}<div className="editor-tools"><button type="button" onClick={onDownload}><Icon name="download" />Baixar</button></div></header>
      <Suspense fallback={<Waiting />}>
        {kind === "pdf" ? <PdfView machineId={machine.id} path={path} />
          : kind === "old" ? <Empty><p>O painel não abre este formato, que é antigo ou de outro programa. Baixe o arquivo, ou salve-o como .docx, .xlsx, .pptx ou .pdf.</p></Empty>
          : <Whole machineId={machine.id} path={path}>{(data) => (
            kind === "word" ? <WordView data={data} />
              : kind === "sheet" ? <Read kind="sheet" data={data}>{(sheets) => <SheetView sheets={sheets} />}</Read>
              : kind === "slides" ? <Read kind="slides" data={data}>{(slides) => <SlidesView slides={slides} />}</Read>
              : <Read kind="archive" data={data}>{(entries) => <ArchiveView entries={entries} />}</Read>
          )}</Whole>}
      </Suspense>
    </section>
  );
}

/** Traz o arquivo inteiro antes de mostrar. */
function Whole({ machineId, path, children }: { machineId: string; path: string; children: (data: Uint8Array) => ReactNode }): ReactNode {
  const { askFile } = usePanel();
  const [data, setData] = useState<Uint8Array>();
  const [share, setShare] = useState(0);
  const [problem, setProblem] = useState<string>();
  useEffect(() => {
    let stale = false;
    readWhole(askFile, machineId, path, (done) => !stale && setShare(done), MAX_BYTES)
      .then(async (parts) => new Uint8Array(await new Blob(parts).arrayBuffer()))
      .then((read) => !stale && setData(read), (e: Error) => !stale && setProblem(e.message));
    return () => { stale = true; };
  }, [askFile, machineId, path]);
  if (data) return children(data);
  if (problem) return <Waiting problem={problem} />;
  return <Empty><p>Abrindo o documento…</p><progress className="doc-progress" value={share} aria-label="Abrindo o documento" /></Empty>;
}

function Read<K extends ReaderKind>({ kind, data, children }: { kind: K; data: Uint8Array; children: (result: ReadResult<K>) => ReactNode }): ReactNode {
  const [read, setRead] = useState<{ result: ReadResult<K> }>();
  const [problem, setProblem] = useState<string>();
  useEffect(() => {
    let stale = false;
    const { result, cancel } = readDocument(kind, data);
    result.then((done) => !stale && setRead({ result: done }), (e: Error) => !stale && setProblem(e.message));
    return () => { stale = true; cancel(); };
  }, [kind, data]);
  return read ? children(read.result) : <Waiting problem={problem} />;
}


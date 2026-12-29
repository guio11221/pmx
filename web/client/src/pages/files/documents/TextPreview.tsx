import { lazy, Suspense, useEffect, useState, type ReactNode } from "react";
import { Waiting } from "@/components/Panel.tsx";
import { readDocument } from "@/lib/documents/read.ts";
import type { Sheet } from "@/lib/documents/workbook.ts";
import type { PreviewKind } from "@/lib/fileKinds.ts";
import { readDataUrl } from "@/lib/files.ts";
import { SheetView } from "./SheetView.tsx";

const MarkdownView = lazy(() => import("./MarkdownView.tsx"));
const WAIT_MS = 250;

/** O texto que está no editor, pronto. Acompanha o que a pessoa digita. */
export function TextPreview({ kind, text, machineId, folder }: { kind: PreviewKind; text: string; machineId: string; folder: string }): ReactNode {
  const [shown, setShown] = useState(text);
  useEffect(() => {
    const timer = setTimeout(() => setShown(text), WAIT_MS);
    return () => clearTimeout(timer);
  }, [text]);
  return (
    <div className="preview" role="region" aria-label="Como fica">
      <Suspense fallback={<Waiting />}>{kind === "markdown" ? <MarkdownView text={shown} machineId={machineId} folder={folder} /> : kind === "table" ? <Table text={shown} /> : <Drawing text={shown} />}</Suspense>
    </div>
  );
}

function Table({ text }: { text: string }): ReactNode {
  const [sheets, setSheets] = useState<Sheet[]>();
  const [problem, setProblem] = useState<string>();
  useEffect(() => {
    let stale = false;
    const { result, cancel } = readDocument("csv", new TextEncoder().encode(text));
    result.then((read) => { if (!stale) { setSheets(read); setProblem(undefined); } }, (e: Error) => !stale && setProblem(e.message));
    return () => { stale = true; cancel(); };
  }, [text]);
  return problem || !sheets ? <Waiting problem={problem} /> : <SheetView sheets={sheets} />;
}

/** Dentro de uma imagem, os scripts de um SVG não rodam. */
function Drawing({ text }: { text: string }): ReactNode {
  const [url, setUrl] = useState<string>();
  const [broken, setBroken] = useState(false);
  useEffect(() => {
    let stale = false;
    void readDataUrl(new Blob([text], { type: "image/svg+xml" })).then((read) => { if (!stale) { setUrl(read); setBroken(false); } });
    return () => { stale = true; };
  }, [text]);
  return <div className="file-image">{broken ? "O desenho tem um erro e não dá para mostrar." : url && <img src={url} alt="" onError={() => setBroken(true)} />}</div>;
}

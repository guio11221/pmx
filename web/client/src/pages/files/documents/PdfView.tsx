import { AnnotationMode, getDocument, GlobalWorkerOptions, PasswordResponses, PDFDataRangeTransport, type PDFDocumentLoadingTask } from "pdfjs-dist/legacy/build/pdf.mjs";
import workerUrl from "pdfjs-dist/legacy/build/pdf.worker.min.mjs?url";
import { EventBus, LinkTarget, PDFFindController, PDFLinkService, PDFViewer } from "pdfjs-dist/legacy/web/pdf_viewer.mjs";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { FILE_PART_BYTES } from "@pmx/link.ts";
import { Icon } from "@/components/Icon.tsx";
import { Empty, Waiting } from "@/components/Panel.tsx";
import { Field, Form } from "@/components/Form.tsx";
import { readPart, type AskFile } from "@/lib/files.ts";
import { usePanel } from "@/live/PanelContext.ts";
import { PDF_CSS } from "./pdfStyle.ts";
import { openShadow } from "./shadow.ts";
import { Zoom } from "./Zoom.tsx";

GlobalWorkerOptions.workerSrc = workerUrl;

/** Só as partes do arquivo que as páginas abertas precisam: um PDF de 500 MB abre como um pequeno. */
class Ranges extends PDFDataRangeTransport {
  private readonly read: (offset: number) => Promise<Uint8Array>;
  private readonly fail: (e: Error) => void;

  constructor(length: number, start: Uint8Array, read: (offset: number) => Promise<Uint8Array>, fail: (e: Error) => void) {
    super(length, start);
    this.read = read;
    this.fail = fail;
  }

  override requestDataRange(begin: number, end: number): void {
    void (async () => {
      const chunk = new Uint8Array(end - begin);
      for (let done = 0; done < chunk.length;) {
        const part = await this.read(begin + done);
        if (!part.length) throw new Error("O arquivo mudou no servidor enquanto era lido. Abra-o de novo.");
        chunk.set(part.subarray(0, chunk.length - done), done);
        done += part.length;
      }
      this.onDataRange(begin, chunk);
    })().catch(this.fail);
  }
}

async function open(ask: AskFile, machineId: string, path: string, fail: (e: Error) => void): Promise<PDFDocumentLoadingTask> {
  const first = await readPart(ask, machineId, path, 0);
  const source = first.data.length >= first.bytes ? { data: first.data }
    : { range: new Ranges(first.bytes, first.data, (offset) => readPart(ask, machineId, path, offset).then((p) => p.data), fail), rangeChunkSize: FILE_PART_BYTES, disableAutoFetch: true, disableStream: true };
  return getDocument({
    ...source,
    // Sem WebAssembly, que a política de segurança do painel recusa. As imagens de um PDF escaneado são lidas em JavaScript.
    useWasm: false, wasmUrl: "/pdf/wasm/", cMapUrl: "/pdf/cmaps/", cMapPacked: true, standardFontDataUrl: "/pdf/standard_fonts/", iccUrl: "/pdf/iccs/",
  });
}

/** Um PDF, com zoom e busca. O texto pode ser selecionado e copiado. */
export default function PdfView({ machineId, path }: { machineId: string; path: string }): ReactNode {
  const { askFile } = usePanel();
  const host = useRef<HTMLDivElement>(null);
  const viewer = useRef<PDFViewer>(undefined);
  const bus = useRef<EventBus>(undefined);
  const [problem, setProblem] = useState<string>();
  const [pages, setPages] = useState(0);
  const [page, setPage] = useState(1);
  const [zoom, setZoom] = useState(1);
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<{ current: number; total: number }>();
  const [password, setPassword] = useState<{ wrong: boolean; answer: (text: string) => void }>();

  useEffect(() => {
    let closed = false;
    let task: PDFDocumentLoadingTask | undefined;
    const root = openShadow(host.current!, PDF_CSS);
    const container = document.createElement("div");
    const inner = document.createElement("div");
    container.className = "container";
    container.tabIndex = 0;
    inner.className = "pdfViewer";
    container.append(inner);
    root.append(container);
    const eventBus = new EventBus();
    const linkService = new PDFLinkService({ eventBus, externalLinkTarget: LinkTarget.BLANK });
    const findController = new PDFFindController({ eventBus, linkService });
    // Só os links do documento: os formulários e os scripts dele ficam de fora.
    const view = new PDFViewer({ container, viewer: inner, eventBus, linkService, findController, annotationMode: AnnotationMode.ENABLE });
    linkService.setViewer(view);
    viewer.current = view;
    bus.current = eventBus;
    eventBus.on("pagesinit", () => { view.currentScaleValue = "auto"; });
    eventBus.on("pagechanging", ({ pageNumber }: { pageNumber: number }) => setPage(pageNumber));
    eventBus.on("scalechanging", ({ scale }: { scale: number }) => setZoom(scale));
    const tellFound = ({ matchesCount }: { matchesCount: { current: number; total: number } }) => setFound(matchesCount);
    eventBus.on("updatefindmatchescount", tellFound);
    eventBus.on("updatefindcontrolstate", tellFound);
    const fail = (e: Error) => { if (!closed) setProblem(explain(e)); };
    open(askFile, machineId, path, fail).then(async (opened) => {
      task = opened;
      if (closed) return void opened.destroy();
      opened.onPassword = (answer: (text: string) => void, reason: number) => setPassword({ wrong: reason === PasswordResponses.INCORRECT_PASSWORD, answer });
      const pdf = await opened.promise;
      if (closed) return;
      setPassword(undefined);
      setPages(pdf.numPages);
      linkService.setDocument(pdf);
      view.setDocument(pdf);
    }).catch(fail);
    // Ao mudar a largura, a página se ajusta se a pessoa não escolheu um zoom.
    const observer = new ResizeObserver(() => { if (view.pdfDocument && view.currentScaleValue === "auto") view.currentScaleValue = "auto"; });
    observer.observe(host.current!);
    return () => {
      closed = true;
      observer.disconnect();
      view.setDocument(null as never);
      void task?.destroy();
      viewer.current = undefined;
    };
  }, [askFile, machineId, path]);

  const search = (text: string, again = false, back = false) => {
    if (!text) setFound(undefined);
    bus.current?.dispatch("find", { source: viewer.current, type: again ? "again" : "", query: text, caseSensitive: false, entireWord: false, highlightAll: true, findPrevious: back, matchDiacritics: false });
  };
  const goTo = (number: number) => { if (viewer.current && number >= 1 && number <= pages) viewer.current.currentPageNumber = number; };
  return (
    <>
      <div className="doc-bar">
        <button type="button" className="icon-button" aria-label="Página anterior" disabled={page <= 1} onClick={() => goTo(page - 1)}><Icon name="up" /></button>
        <button type="button" className="icon-button" aria-label="Próxima página" disabled={page >= pages} onClick={() => goTo(page + 1)}><Icon name="down" /></button>
        <label className="page-number"><input key={page} type="text" inputMode="numeric" aria-label="Página" defaultValue={page} onKeyDown={(e) => { if (e.key === "Enter") goTo(Number(e.currentTarget.value)); }} onBlur={(e) => { e.currentTarget.value = String(page); }} /> de {pages || "–"}</label>
        <Zoom value={zoom} onChange={(value) => { if (viewer.current) viewer.current.currentScale = value; }} />
        <button type="button" className="icon-button" aria-label="Ajustar à largura" title="Ajustar à largura" onClick={() => { if (viewer.current) viewer.current.currentScaleValue = "page-width"; }}><Icon name="expand" /></button>
        <span className="footer-gap" />
        {query && found && <span>{found.total ? `${found.current} de ${found.total}` : "Nada achado"}</span>}
        <input type="search" placeholder="Buscar" aria-label="Buscar no PDF" value={query} onChange={(e) => { setQuery(e.target.value); search(e.target.value); }} onKeyDown={(e) => { if (e.key === "Enter") search(query, true, e.shiftKey); }} />
      </div>
      {problem ? <Waiting problem={problem} /> : password ? (
        <Empty>
          <p>Este PDF está protegido com senha.</p>
          <Form submit="Abrir" onSubmit={async ({ password: typed }) => { if (password.wrong) setPassword({ ...password, wrong: false }); password.answer(typed!); }}>
            <Field label="Senha do PDF" name="password" type="password" autoComplete="off" autoFocus />
          </Form>
          {password.wrong && <p className="bad">Senha incorreta.</p>}
        </Empty>
      ) : !pages && <Waiting />}
      <div ref={host} className="doc-pdf" hidden={!pages || problem !== undefined} />
    </>
  );
}

function explain(e: Error): string {
  if (e.name === "InvalidPDFException") return "Este PDF está danificado. Baixe-o para tentar em outro programa.";
  return e.name === "Error" ? e.message : "Não deu para abrir este PDF. Baixe-o para ver.";
}

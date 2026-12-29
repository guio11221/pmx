import { useEffect, useMemo, useState, type ReactNode } from "react";
import type { LogFileInfo } from "@pmx/link.ts";
import type { LogTarget } from "@web/api.ts";
import { Icon } from "@/components/Icon.tsx";
import { Waiting } from "@/components/Panel.tsx";
import { bytes } from "@/lib/files.ts";
import { count, plural } from "@/lib/format.ts";
import { LogLines } from "./LogLines.tsx";
import { matcher, termsOf } from "./query.ts";
import { buildRecords, type LogRecord } from "./records.ts";

const FIRST_BYTES = 1024 ** 2;
/** Mais que isso no navegador fica lento. O arquivo inteiro dá para baixar. */
const MOST_BYTES = 16 * 1024 ** 2;
const NO_LABELS = new Map();

interface Props {
  target: LogTarget;
  file: LogFileInfo;
  name: string;
  read: (target: LogTarget, name: string, offset: number) => Promise<string>;
  onDownload: () => void;
  onClose: () => void;
}

/** Um arquivo de log aberto, a partir do fim. */
export function LogFileView({ target, file, name, read, onDownload, onClose }: Props): ReactNode {
  const [part, setPart] = useState(FIRST_BYTES);
  const [records, setRecords] = useState<LogRecord[]>();
  const [loading, setLoading] = useState(true);
  const [problem, setProblem] = useState<string>();
  const [query, setQuery] = useState("");
  const [paused, setPaused] = useState(false);
  useEffect(() => {
    let current = true;
    setLoading(true);
    const start = Math.max(0, file.sizeBytes - part);
    read(target, file.name, start).then((text) => {
      if (!current) return;
      const lines = text.split("\n");
      if (start) lines.shift(); // Começa no meio dela.
      setRecords(buildRecords(lines.map((line, id) => ({ ...target, id, source: file.source, text: line }))));
    }, (e: Error) => current && setProblem(e.message)).finally(() => current && setLoading(false));
    return () => { current = false; };
  }, [part]);
  const shown = useMemo(() => records?.filter(matcher(query)) ?? [], [records, query]);
  const terms = useMemo(() => termsOf(query), [query]);
  const isPart = file.sizeBytes > part;
  return (
    <div className="log-file">
      <div className="toolbar">
        <button type="button" className="icon-button" aria-label="Voltar aos arquivos" title="Voltar aos arquivos" onClick={onClose}><Icon name="chevron" /></button>
        <b>{name}</b><code>{file.name}</code>
        <label className="log-search"><Icon name="search" /><input type="search" placeholder="Buscar neste arquivo" aria-label="Buscar neste arquivo" autoComplete="off" spellCheck={false} value={query} onChange={(e) => setQuery(e.target.value)} /></label>
        <div className="toolbar-end">
          {isPart && (part < MOST_BYTES ? <button type="button" disabled={loading} onClick={() => setPart(part * 4)}>{loading ? "Carregando…" : "Carregar mais do começo"}</button> : <span className="muted">Para ver o resto, baixe o arquivo.</span>)}
          <button type="button" className="icon-button" aria-label="Baixar o arquivo" title="Baixar o arquivo" onClick={onDownload}><Icon name="download" /></button>
        </div>
      </div>
      {!records ? <Waiting problem={problem} /> : <LogLines plain records={shown} labels={NO_LABELS} terms={terms} filtering={query !== ""} paused={paused} resume="Ir para o fim" onPause={setPaused} empty={query ? "Nenhuma linha com essa busca." : "O arquivo está vazio."} />}
      {records && <p className="log-foot"><span>{isPart ? `Os últimos ${bytes(part)} de ${bytes(file.sizeBytes)}` : bytes(file.sizeBytes)}</span><span>{query ? `${count(shown.length)} de ` : ""}{plural(records.length, "linha", "linhas")}</span></p>}
    </div>
  );
}

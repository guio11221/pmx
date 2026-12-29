import { lazy, Suspense, useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import type { FileContent } from "@pmx/link.ts";
import type { MachineInfo } from "@web/api.ts";
import { Icon } from "@/components/Icon.tsx";
import { Empty, Waiting } from "@/components/Panel.tsx";
import { bytes, drafts, fromEditor, splitPath, toEditor } from "@/lib/files.ts";
import { indentOf, previewOf } from "@/lib/fileKinds.ts";
import { plural } from "@/lib/format.ts";
import { fileId } from "@/lib/openFiles.ts";
import { useSaved } from "@/lib/saved.ts";
import { usePanel } from "@/live/PanelContext.ts";
import { BackupsDialog } from "./BackupsDialog.tsx";
import { TextPreview } from "./documents/TextPreview.tsx";
import type { CursorInfo, EditorHandle, Jump } from "./editor/CodeEditor.tsx";
import { languageOf } from "./editor/languages.ts";

// O editor só é baixado quando alguém abre um arquivo.
const CodeEditor = lazy(() => import("./editor/CodeEditor.tsx"));
const isFlag = (value: unknown): value is boolean => typeof value === "boolean";
/** Do texto que o servidor manda quando outra pessoa salvou antes. */
const isConflict = (problem: string): boolean => problem.includes("mudou no servidor");

interface Props {
  machine: MachineInfo;
  path: string;
  /** As abas, que dividem a linha com os botões. */
  tabs: ReactNode;
  jump?: Jump;
  onSaved: () => void;
  /** Passou a ter, ou deixou de ter, algo por salvar. */
  onDraft: () => void;
  onDownload: () => void;
}

/** Um arquivo de texto aberto para editar. O que não foi salvo continua lá se a pessoa trocar de tela. */
export function FileEditor({ machine, path, tabs, jump, onSaved, onDraft, onDownload }: Props): ReactNode {
  const { askFile, notify, confirm } = usePanel();
  const id = fileId(machine.id, path);
  const { folder, name } = splitPath(path);
  const preview = previewOf(name);
  const [file, setFile] = useState<FileContent>();
  const [text, setText] = useState("");
  const [problem, setProblem] = useState<string>();
  const [saving, setSaving] = useState(false);
  const [choosing, setChoosing] = useState(false);
  const [comparing, setComparing] = useState(false);
  const [wrap, setWrap] = useSaved("pmx-editor-wrap", false, isFlag);
  const [previewing, setPreviewing] = useSaved("pmx-editor-preview", false, isFlag);
  const [cursor, setCursor] = useState<CursorInfo>({ line: 1, column: 1, selected: 0, errors: 0 });
  const editor = useRef<EditorHandle>(null);
  const saved = file && toEditor(file.content);
  const changed = saved !== undefined && text !== saved;

  const load = () => {
    setProblem(undefined);
    askFile<FileContent>(machine.id, { type: "read", path }).then((read) => {
      const draft = drafts.get(id);
      if (draft && draft.version !== read.version) setProblem("O arquivo mudou no servidor depois que você começou a editar. Salvar agora troca o que está lá pelo que está na tela.");
      setFile(read);
      setText(draft?.text ?? toEditor(read.content));
    }, (e: Error) => setProblem(e.message));
  };
  useEffect(load, [askFile, machine.id, path]);
  useEffect(() => {
    onDraft();
    if (!changed) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    addEventListener("beforeunload", warn);
    return () => removeEventListener("beforeunload", warn);
  }, [changed]);

  if (!file) {
    return (
      <section className="editor" aria-label={name}>
        <header>{tabs}</header>
        {!problem ? <Waiting /> : <Empty><p>{problem}</p><div className="buttons"><button type="button" onClick={load}>Tentar de novo</button><button type="button" onClick={onDownload}><Icon name="download" />Baixar</button></div></Empty>}
      </section>
    );
  }
  const type = (value: string) => {
    setText(value);
    if (value === saved) drafts.delete(id);
    else drafts.set(id, { text: value, version: file.version });
  };
  const save = async () => {
    if (!changed || saving) return;
    setSaving(true);
    setProblem(undefined);
    const content = fromEditor(text, file.content);
    try {
      const { version } = await askFile<{ version: string }>(machine.id, { type: "write", path, content, version: file.version });
      setFile({ content, version });
      setComparing(false);
      // Enquanto salvava, a pessoa pode ter continuado a digitar.
      const draft = drafts.get(id);
      if (draft?.text === text) drafts.delete(id);
      else if (draft) drafts.set(id, { ...draft, version });
      notify("Arquivo salvo");
      onSaved();
    } catch (e) {
      setProblem((e as Error).message);
    }
    setSaving(false);
  };
  const discard = async () => {
    if (!(await confirm({ title: "Descartar o que você mudou?", text: `${name} volta a ficar como está no servidor.`, button: "Descartar" }))) return;
    drafts.delete(id);
    setComparing(false);
    load();
  };
  /** Traz a versão que está no servidor agora e mostra as diferenças. O texto da tela fica, e salvar passa a valer. */
  const compareAgain = () => askFile<FileContent>(machine.id, { type: "read", path }).then((read) => {
    setFile(read);
    drafts.set(id, { text, version: read.version });
    setComparing(true);
    setProblem(undefined);
  }, (e: Error) => setProblem(e.message));
  const onKeyDown = (event: KeyboardEvent) => {
    if (!(event.ctrlKey || event.metaKey) || event.altKey || event.key.toLowerCase() !== "s") return;
    event.preventDefault();
    void save();
  };
  const indent = indentOf(saved!);
  return (
    <section className="editor" aria-label={name} onKeyDown={onKeyDown}>
      <header>
        {tabs}
        <div className="editor-tools">
          <button type="button" className="icon-button" aria-label="Buscar e trocar" title="Buscar e trocar (Ctrl F)" onClick={() => editor.current?.search()}><Icon name="search" /></button>
          <button type="button" className="icon-button" aria-label="Ver o que mudou" title="Ver o que mudou" aria-pressed={comparing} disabled={!changed && !comparing} onClick={() => setComparing(!comparing)}><Icon name="compare" /></button>
          <button type="button" className="icon-button" aria-label="Quebrar linhas" title="Quebrar linhas" aria-pressed={wrap} onClick={() => setWrap(!wrap)}><Icon name="wrap" /></button>
          {preview && <button type="button" className="icon-button" aria-label="Ver como fica" title="Ver como fica" aria-pressed={previewing} onClick={() => setPreviewing(!previewing)}><Icon name={preview === "table" ? "table" : "eye"} /></button>}
          <button type="button" className="icon-button" aria-label="Versões anteriores" title="Versões anteriores" onClick={() => setChoosing(true)}><Icon name="events" /></button>
          <button type="button" className="icon-button" aria-label="Baixar" title="Baixar" onClick={onDownload}><Icon name="download" /></button>
          {changed && <button type="button" onClick={() => void discard()}>Descartar</button>}
          <button type="button" className="primary" disabled={!changed || saving} title="Salvar (Ctrl S)" onClick={() => void save()}>{saving ? "Salvando…" : "Salvar"}</button>
        </div>
      </header>
      {problem && (
        <div className="problem" role="alert">
          <p>{problem}</p>
          {changed && isConflict(problem) && <div className="buttons"><button type="button" onClick={() => void compareAgain()}>Ver as diferenças</button><button type="button" onClick={() => void discard()}>Abrir a versão do servidor</button></div>}
        </div>
      )}
      <div className="editor-main" data-preview={(preview && previewing) || undefined}>
        <Suspense fallback={<Waiting />}>
          <CodeEditor ref={editor} id={id} name={name} value={text} original={saved!} comparing={comparing} wrap={wrap} jump={jump} onChange={type} onCursor={setCursor} />
        </Suspense>
        {preview && previewing && <TextPreview kind={preview} text={text} machineId={machine.id} folder={folder} />}
      </div>
      <footer>
        <span>Linha {cursor.line}, coluna {cursor.column}</span>
        {cursor.selected > 0 && <span>{plural(cursor.selected, "selecionado", "selecionados")}</span>}
        {cursor.errors > 0 && <span className="bad">JSON com erro</span>}
        <span className="footer-gap" />
        <span>{languageOf(name).name}</span>
        <span className="footer-more">{indent === "\t" ? "Tabulação" : `${indent.length} espaços`}</span>
        <span className="footer-more">{file.content.includes("\r\n") ? "CRLF" : "LF"}</span>
        <span className="footer-more">{bytes(new Blob([text]).size)}</span>
      </footer>
      {choosing && <BackupsDialog machineId={machine.id} path={path} onPick={(content) => { type(toEditor(content)); setComparing(true); }} onClose={() => setChoosing(false)} />}
    </section>
  );
}

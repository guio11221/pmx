import { lazy, Suspense, useEffect, useEffectEvent, useRef, useState, type KeyboardEvent, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";
import type { FileContent, GitOriginal } from "@pmx/link.ts";
import type { MachineInfo } from "@web/api.ts";
import { Icon } from "@/components/Icon.tsx";
import { Menu } from "@/components/Menu.tsx";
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
import { canFormat, format } from "./editor/format.ts";
import { languageOf } from "./editor/languages.ts";
import type { CodeSymbol } from "./editor/symbols.ts";
import { readFormatConfig } from "./formatConfig.ts";

// O editor só é baixado quando alguém abre um arquivo.
const CodeEditor = lazy(() => import("./editor/CodeEditor.tsx"));
const isFlag = (value: unknown): value is boolean => typeof value === "boolean";
/** Do texto que o servidor manda quando outra pessoa salvou antes. */
const isConflict = (problem: string): boolean => problem.includes("mudou no servidor");

/** O que a paleta e as teclas pedem ao editor em que a pessoa está. */
export interface EditorActions {
  path: string;
  /** Onde está o cursor. */
  line: number;
  save: () => void;
  format: () => void;
  find: () => void;
  compare: () => void;
  goToChange: (step: -1 | 1) => void;
  symbols: () => CodeSymbol[];
  word: () => string | undefined;
  canFormat: boolean;
  /** O projeto tem Git, e este arquivo já estava no último commit. */
  inGit: boolean;
}

/** O caminho até as funções de agora do editor, que mudam a cada desenho. */
export type ActiveEditor = RefObject<RefObject<EditorActions | undefined> | undefined>;

export interface EditorProps {
  machine: MachineInfo;
  path: string;
  /** A raiz do projeto, onde ficam as escolhas do formatador. */
  root: string;
  /** Muda quando os arquivos podem ter mudado por fora: o texto e o último commit são lidos de novo. */
  revision: number;
  /** Quem recebe os comandos: o último em que a pessoa mexeu. */
  active: ActiveEditor;
  /** As abas, que dividem a linha com os botões. */
  tabs: ReactNode;
  /** O lugar deste arquivo na barra de baixo. Só o que está em uso tem um. */
  status?: HTMLElement | null;
  jump?: Jump;
  onSaved: () => void;
  /** Passou a ter, ou deixou de ter, algo por salvar. */
  onDraft: () => void;
  onDownload: () => void;
  onDefinition: (word: string) => void;
}

/** Um arquivo de texto aberto para editar. O que não foi salvo continua lá se a pessoa trocar de tela. */
export function FileEditor({ machine, path, root, revision, active, tabs, status, jump, onSaved, onDraft, onDownload, onDefinition }: EditorProps): ReactNode {
  const { askFile, notify, fail, confirm } = usePanel();
  const id = fileId(machine.id, path);
  const { folder, name } = splitPath(path);
  const preview = previewOf(name);
  const [file, setFile] = useState<FileContent>();
  const [text, setText] = useState("");
  const [problem, setProblem] = useState<string>();
  const [saving, setSaving] = useState(false);
  const [choosing, setChoosing] = useState(false);
  /** Com o que está no servidor ou com o último commit. */
  const [comparing, setComparing] = useState<"saved" | "commit">();
  const [committed, setCommitted] = useState<string>();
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
  /** Sem apagar a tela nem mostrar falhas: a pessoa não pediu nada. */
  const refresh = useEffectEvent(() => {
    askFile<FileContent>(machine.id, { type: "read", path }).then((read) => {
      const draft = drafts.get(id);
      if (!draft) {
        setProblem(undefined);
        setFile(read);
        setText(toEditor(read.content));
      } else if (draft.version !== read.version) setProblem("O arquivo mudou no servidor depois que você começou a editar. Salvar agora troca o que está lá pelo que está na tela.");
    }, () => undefined);
  });
  const first = useRef(revision);
  useEffect(() => { if (revision !== first.current) refresh(); }, [revision]);
  // Uma queda da conexão não é motivo para ler de novo: ao voltar, isso poderia pedir a senha sem a pessoa ter feito nada.
  const hasGit = useRef(false);
  hasGit.current ||= machine.terminal?.ide === true;
  useEffect(() => {
    if (!hasGit.current) return;
    let stale = false;
    askFile<GitOriginal>(machine.id, { type: "git-original", path }).then(({ content }) => { if (!stale) setCommitted(content === undefined ? undefined : toEditor(content)); }, () => undefined);
    return () => { stale = true; };
  }, [askFile, machine.id, hasGit.current, path, revision]);
  // Depois de um commit não há mais o que comparar.
  useEffect(() => { if (committed === undefined || committed === saved) setComparing((mode) => (mode === "commit" ? undefined : mode)); }, [committed]);
  useEffect(() => { if (jump?.diff) setComparing("commit"); }, [jump]);
  const latest = useRef<EditorActions>(undefined);
  useEffect(() => {
    active.current = latest;
    return () => { if (active.current === latest) active.current = undefined; };
  }, [active]);
  useEffect(() => {
    onDraft();
    if (!changed) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    addEventListener("beforeunload", warn);
    return () => removeEventListener("beforeunload", warn);
  }, [changed]);

  latest.current = {
    path, line: cursor.line, canFormat: canFormat(name), inGit: committed !== undefined,
    save: () => void save(), format: () => void tidy(), find: () => editor.current?.search(), compare: () => toggle("commit"),
    goToChange: (step) => editor.current?.goToChange(step), symbols: () => editor.current?.symbols() ?? [], word: () => editor.current?.word(),
  };
  if (!file) {
    return (
      <section className="editor" aria-label={name}>
        <header>{tabs}</header>
        {!problem ? <Waiting /> : <Empty><p>{problem}</p><div className="buttons"><button type="button" onClick={load}>Tentar de novo</button><button type="button" onClick={onDownload}><Icon name="download" />Baixar</button></div></Empty>}
      </section>
    );
  }
  function type(value: string): void {
    setText(value);
    if (value === saved) drafts.delete(id);
    else drafts.set(id, { text: value, version: file!.version });
  }
  function toggle(mode: "saved" | "commit"): void {
    setComparing(comparing === mode ? undefined : mode);
  }
  async function tidy(): Promise<void> {
    if (!editor.current || !file) return;
    try {
      const before = text;
      const done = await format(name, text, editor.current.cursor(), await readFormatConfig(askFile, machine.id, root, folder));
      // Enquanto formatava, a pessoa pode ter continuado a digitar.
      if ((drafts.get(id)?.text ?? saved) !== before) return;
      if (done.text === before) notify("Já estava formatado");
      else editor.current?.apply(done.text, done.cursor);
    } catch (e) {
      fail((e as Error).message);
    }
  }
  async function save(): Promise<void> {
    if (!file || !changed || saving) return;
    setSaving(true);
    setProblem(undefined);
    const content = fromEditor(text, file.content);
    try {
      const { version } = await askFile<{ version: string }>(machine.id, { type: "write", path, content, version: file.version });
      setFile({ content, version });
      setComparing(undefined);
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
  }
  const discard = async () => {
    if (!(await confirm({ title: "Descartar o que você mudou?", text: `${name} volta a ficar como está no servidor.`, button: "Descartar" }))) return;
    drafts.delete(id);
    setComparing(undefined);
    load();
  };
  /** Traz a versão que está no servidor agora e mostra as diferenças. O texto da tela fica, e salvar passa a valer. */
  const compareAgain = () => askFile<FileContent>(machine.id, { type: "read", path }).then((read) => {
    setFile(read);
    drafts.set(id, { text, version: read.version });
    setComparing("saved");
    setProblem(undefined);
  }, (e: Error) => setProblem(e.message));
  const onKeyDown = (event: KeyboardEvent) => {
    if (!(event.ctrlKey || event.metaKey) || event.altKey || event.key.toLowerCase() !== "s") return;
    event.preventDefault();
    void save();
  };
  const indent = indentOf(saved!);
  return (
    <section className="editor" aria-label={name} onKeyDown={onKeyDown} onFocus={() => { active.current = latest; }}>
      <header>
        {tabs}
        <div className="editor-tools">
          {committed !== undefined && <button type="button" className="icon-button" aria-label="Comparar com o último commit" title="Comparar com o último commit" aria-pressed={comparing === "commit"} disabled={committed === text && comparing !== "commit"} onClick={() => toggle("commit")}><Icon name="compare" /></button>}
          {preview && <button type="button" className="icon-button" aria-label="Ver como fica" title="Ver como fica" aria-pressed={previewing} onClick={() => setPreviewing(!previewing)}><Icon name={preview === "table" ? "table" : "eye"} /></button>}
          <Menu label="Mais ações do arquivo" items={[
            { label: "Buscar e trocar", icon: "search", onSelect: () => editor.current?.search() },
            canFormat(name) && { label: "Formatar", icon: "code", onSelect: () => void tidy() },
            { label: comparing === "saved" ? "Fechar a comparação" : "Ver o que falta salvar", icon: "compare", disabled: !changed && comparing !== "saved", onSelect: () => toggle("saved") },
            { label: wrap ? "Não quebrar linhas" : "Quebrar linhas", icon: "wrap", onSelect: () => setWrap(!wrap) },
            { label: "Versões anteriores", icon: "events", onSelect: () => setChoosing(true) },
            { label: "Baixar", icon: "download", onSelect: onDownload },
          ]} />
          {(changed || saving) && <button type="button" onClick={() => void discard()}>Descartar</button>}
          {(changed || saving) && <button type="button" className="primary" disabled={saving} title="Salvar (Ctrl S)" onClick={() => void save()}>{saving ? "Salvando…" : "Salvar"}</button>}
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
          <CodeEditor ref={editor} id={id} name={name} value={text} original={comparing === "commit" ? committed ?? saved! : saved!} comparing={comparing !== undefined} committed={committed} wrap={wrap} jump={jump} onChange={type} onCursor={setCursor} onDefinition={onDefinition} />
        </Suspense>
        {preview && previewing && <TextPreview kind={preview} text={text} machineId={machine.id} folder={folder} />}
      </div>
      {status && createPortal(<>
        <span>Linha {cursor.line}, coluna {cursor.column}</span>
        {cursor.selected > 0 && <span>{plural(cursor.selected, "selecionado", "selecionados")}</span>}
        {cursor.errors > 0 && <span className="bad">JSON com erro</span>}
        <span>{languageOf(name).name}</span>
        <span className="footer-more">{indent === "\t" ? "Tabulação" : `${indent.length} espaços`}</span>
        <span className="footer-more">{file.content.includes("\r\n") ? "CRLF" : "LF"}</span>
        <span className="footer-more">{bytes(new Blob([text]).size)}</span>
      </>, status)}
      {choosing && <BackupsDialog machineId={machine.id} path={path} onPick={(content) => { type(toEditor(content)); setComparing("saved"); }} onClose={() => setChoosing(false)} />}
    </section>
  );
}

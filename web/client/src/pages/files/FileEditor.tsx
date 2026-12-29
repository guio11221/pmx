import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import type { FileContent } from "@pmx/link.ts";
import type { MachineInfo } from "@web/api.ts";
import { Icon } from "@/components/Icon.tsx";
import { Waiting } from "@/components/Panel.tsx";
import { bytes, drafts, fromEditor, splitPath, toEditor } from "@/lib/files.ts";
import { filesPath } from "@/lib/route.ts";
import { plural } from "@/lib/format.ts";
import { usePanel } from "@/live/PanelContext.ts";
import { BackupsDialog } from "./BackupsDialog.tsx";

/** Um arquivo de texto aberto para editar. O que não foi salvo continua lá se a pessoa trocar de tela. */
export function FileEditor({ machine, path, onSaved, onDownload }: { machine: MachineInfo; path: string; onSaved: () => void; onDownload: () => void }): ReactNode {
  const { askFile, notify, confirm } = usePanel();
  const id = `${machine.id} ${path}`;
  const [file, setFile] = useState<FileContent>();
  const [text, setText] = useState("");
  const [problem, setProblem] = useState<string>();
  const [saving, setSaving] = useState(false);
  const [choosing, setChoosing] = useState(false);
  const gutter = useRef<HTMLPreElement>(null);
  const saved = file && toEditor(file.content);
  const changed = saved !== undefined && text !== saved;
  const lines = useMemo(() => text.split("\n").length, [text]);
  const numbers = useMemo(() => Array.from({ length: lines }, (_, i) => i + 1).join("\n"), [lines]);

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
    if (!changed) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    addEventListener("beforeunload", warn);
    return () => removeEventListener("beforeunload", warn);
  }, [changed]);

  if (!file) return <Waiting problem={problem} />;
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
    if (!(await confirm({ title: "Descartar o que você mudou?", text: `${splitPath(path).name} volta a ficar como está no servidor.`, button: "Descartar" }))) return;
    drafts.delete(id);
    load();
  };
  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s") {
      event.preventDefault();
      void save();
    } else if (event.key === "Tab" && !event.shiftKey && !event.ctrlKey && !event.altKey) {
      event.preventDefault();
      // Assim o Ctrl+Z do navegador continua funcionando.
      document.execCommand("insertText", false, "  ");
    } else if (event.key === "Escape") event.currentTarget.blur(); // Para sair do campo só com o teclado.
  };
  return (
    <section className="editor" aria-label={splitPath(path).name}>
      <header>
        <a className="icon-button" href={filesPath(machine.id, splitPath(path).folder)} aria-label="Fechar o arquivo" title="Fechar o arquivo"><Icon name="close" /></a>
        <h2 title={path}>{splitPath(path).name}{changed && <small>não salvo</small>}</h2>
        <button type="button" className="icon-button" aria-label="Versões anteriores" title="Versões anteriores" onClick={() => setChoosing(true)}><Icon name="events" /></button>
        <button type="button" className="icon-button" aria-label="Baixar" title="Baixar" onClick={onDownload}><Icon name="download" /></button>
        {changed && <button type="button" onClick={() => void discard()}>Descartar</button>}
        <button type="button" className="primary" disabled={!changed || saving} title="Ctrl S" onClick={() => void save()}>{saving ? "Salvando…" : "Salvar"}</button>
      </header>
      {problem && <p className="problem" role="alert">{problem}{changed && <> <button type="button" className="link-button" onClick={() => void discard()}>Abrir a versão do servidor</button></>}</p>}
      <div className="editor-body">
        <pre ref={gutter} aria-hidden="true">{numbers}</pre>
        <textarea value={text} wrap="off" spellCheck={false} autoCapitalize="none" autoComplete="off" aria-label={`Conteúdo de ${splitPath(path).name}`}
          onChange={(e) => type(e.target.value)} onKeyDown={onKeyDown} onScroll={(e) => { gutter.current!.scrollTop = e.currentTarget.scrollTop; }} />
      </div>
      <footer><span>{plural(lines, "linha", "linhas")}</span><span>{bytes(new Blob([text]).size)}</span><span>{file.content.includes("\r\n") ? "CRLF" : "LF"}</span></footer>
      {choosing && <BackupsDialog machineId={machine.id} path={path} onPick={(content) => type(toEditor(content))} onClose={() => setChoosing(false)} />}
    </section>
  );
}

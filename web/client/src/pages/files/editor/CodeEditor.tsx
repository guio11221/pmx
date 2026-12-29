import { autocompletion, closeBrackets, closeBracketsKeymap, completeAnyWord, completionKeymap, type CompletionContext } from "@codemirror/autocomplete";
import { defaultKeymap, history, historyField, historyKeymap, indentWithTab } from "@codemirror/commands";
import { bracketMatching, foldGutter, foldKeymap, indentOnInput, indentUnit } from "@codemirror/language";
import { diagnosticCount, linter } from "@codemirror/lint";
import { unifiedMergeView } from "@codemirror/merge";
import { highlightSelectionMatches, openSearchPanel, search, searchKeymap } from "@codemirror/search";
import { Compartment, EditorState, type Extension } from "@codemirror/state";
import { crosshairCursor, drawSelection, dropCursor, EditorView, highlightActiveLine, highlightActiveLineGutter, highlightSpecialChars, keymap, lineNumbers, rectangularSelection } from "@codemirror/view";
import { useEffect, useImperativeHandle, useRef, type ReactNode, type Ref } from "react";
import { toEditor } from "@/lib/files.ts";
import { indentOf } from "@/lib/fileKinds.ts";
import { editorStates, hasTab } from "@/lib/openFiles.ts";
import { committedGutter, nextChange, setCommitted } from "./changes.ts";
import { isStrictJson, languageOf } from "./languages.ts";
import { PHRASES } from "./phrases.ts";
import { symbolsOf, type CodeSymbol } from "./symbols.ts";
import { theme } from "./theme.ts";

export interface CursorInfo {
  line: number;
  column: number;
  selected: number;
  /** Erros achados no texto. Só o JSON é conferido. */
  errors: number;
}

/** Para onde ir no texto, vindo de uma busca. Cada pedido é um objeto novo, e só vale uma vez. */
export interface Jump {
  path: string;
  line: number;
  column?: number;
  /** Quanto selecionar. */
  length?: number;
  /** Mostra o que mudou desde o último commit. */
  diff?: boolean;
}
const done = new WeakSet<Jump>();

export interface EditorHandle {
  search: () => void;
  focus: () => void;
  symbols: () => CodeSymbol[];
  /** O nome em que o cursor está. */
  word: () => string | undefined;
  cursor: () => number;
  /** Troca o texto mexendo só no que mudou, para o desfazer e a rolagem continuarem. */
  apply: (text: string, cursor: number) => void;
  goToChange: (step: -1 | 1) => void;
}

interface Props {
  ref?: Ref<EditorHandle>;
  /** Da máquina e do caminho: guarda o desfazer e o cursor entre uma visita e outra. */
  id: string;
  name: string;
  value: string;
  /** O que está no servidor. Com `comparing`, as diferenças aparecem no texto. */
  original: string;
  comparing: boolean;
  /** Como estava no último commit. Ausente fora do Git, ou em um arquivo novo. */
  committed?: string;
  wrap: boolean;
  jump?: Jump;
  onChange: (text: string) => void;
  onCursor: (info: CursorInfo) => void;
  /** Ctrl e um clique em um nome. */
  onDefinition: (word: string) => void;
}

function wordAt(state: EditorState, position: number): string | undefined {
  const range = state.wordAt(position);
  return range ? state.sliceDoc(range.from, range.to) : undefined;
}

const HISTORY = { history: historyField };

/** O editor de código. Fica em um shadow root porque a política de segurança do painel recusa os estilos que ele criaria na página. */
export default function CodeEditor({ ref, id, name, value, original, comparing, committed, wrap, jump, onChange, onCursor, onDefinition }: Props): ReactNode {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView>(undefined);
  const shown = useRef(value);
  const parts = useRef({ language: new Compartment(), wrap: new Compartment(), compare: new Compartment() });
  const calls = useRef({ onChange, onCursor, onDefinition });
  calls.current = { onChange, onCursor, onDefinition };

  useImperativeHandle(ref, () => ({
    search: () => view.current && openSearchPanel(view.current),
    focus: () => view.current?.focus(),
    symbols: () => (view.current ? symbolsOf(view.current.state) : []),
    word: () => view.current && wordAt(view.current.state, view.current.state.selection.main.head),
    cursor: () => view.current?.state.selection.main.head ?? 0,
    apply: (text, cursor) => {
      const old = view.current!.state.doc.toString();
      const most = Math.min(old.length, text.length);
      let start = 0;
      while (start < most && old[start] === text[start]) start++;
      let end = 0;
      while (end < most - start && old[old.length - 1 - end] === text[text.length - 1 - end]) end++;
      view.current!.dispatch({ changes: { from: start, to: old.length - end, insert: text.slice(start, text.length - end) }, selection: { anchor: Math.min(cursor, text.length) } });
    },
    goToChange: (step) => {
      const { state } = view.current!;
      const line = nextChange(state, step);
      if (line === undefined) return;
      const { from } = state.doc.line(line);
      view.current!.dispatch({ selection: { anchor: from }, effects: EditorView.scrollIntoView(from, { y: "center" }) });
      view.current!.focus();
    },
  }), []);

  useEffect(() => {
    const { language, wrap: wrapping, compare } = parts.current;
    const extensions: Extension = [
      // Um \r sozinho no meio do texto continua onde está.
      EditorState.lineSeparator.of("\n"),
      EditorView.clipboardInputFilter.of(toEditor),
      EditorState.phrases.of(PHRASES),
      EditorState.allowMultipleSelections.of(true),
      // As palavras do próprio arquivo, quando a linguagem não sugere nada.
      EditorState.languageData.of(() => [{ autocomplete: (context: CompletionContext) => (context.state.languageDataAt("autocomplete", context.pos).length > 1 ? null : completeAnyWord(context)) }]),
      // O Ctrl com um clique vai à definição, então outro cursor é com o Alt, como no VS Code.
      EditorView.clickAddsSelectionRange.of((event) => event.altKey),
      EditorView.domEventHandlers({
        mousedown: (event, editor) => {
          if (!(event.ctrlKey || event.metaKey) || event.button !== 0) return false;
          const position = editor.posAtCoords({ x: event.clientX, y: event.clientY });
          const word = position === null ? undefined : wordAt(editor.state, position);
          if (!word) return false;
          event.preventDefault();
          calls.current.onDefinition(word);
          return true;
        },
      }),
      EditorState.tabSize.of(4),
      indentUnit.of(indentOf(shown.current)),
      EditorView.contentAttributes.of({ "aria-label": `Conteúdo de ${name}`, spellcheck: "false", autocapitalize: "none", autocorrect: "off" }),
      lineNumbers(), committedGutter, foldGutter(), highlightActiveLineGutter(), highlightSpecialChars(), history(), drawSelection(), dropCursor(), indentOnInput(), bracketMatching(),
      closeBrackets(), autocompletion(), rectangularSelection(), crosshairCursor(), highlightActiveLine(), highlightSelectionMatches(), search({ top: true }),
      keymap.of([...closeBracketsKeymap, ...searchKeymap, ...historyKeymap, ...foldKeymap, ...completionKeymap, ...defaultKeymap, indentWithTab]),
      language.of([]), wrapping.of([]), compare.of([]),
      isStrictJson(name) ? linter(async (v) => (await import("@codemirror/lang-json")).jsonParseLinter()(v).map((d) => ({ ...d, message: "O JSON tem um erro aqui ou logo antes." }))) : [],
      theme,
      EditorView.updateListener.of((update) => {
        if (update.docChanged) {
          const text = update.state.doc.toString();
          if (text !== shown.current) {
            shown.current = text;
            calls.current.onChange(text);
          }
        }
        tell(update.state);
      }),
    ];
    const tell = (state: EditorState) => {
      const { head } = state.selection.main;
      const line = state.doc.lineAt(head);
      calls.current.onCursor({ line: line.number, column: head - line.from + 1, selected: state.selection.ranges.reduce((sum, r) => sum + r.to - r.from, 0), errors: diagnosticCount(state) });
    };
    const kept = editorStates.get(id);
    // O texto pode ter mudado em outra tela, e aí o desfazer de antes não serve mais.
    const old = kept && (kept.state as { doc: string }).doc === shown.current ? EditorState.fromJSON(kept.state, { extensions }, HISTORY) : undefined;
    const editor = new EditorView({
      state: old ?? EditorState.create({ doc: shown.current, extensions }),
      root: host.current!.shadowRoot ?? host.current!.attachShadow({ mode: "open" }),
      parent: host.current!.shadowRoot!,
    });
    view.current = editor;
    tell(editor.state);
    if (old && !(jump && !done.has(jump))) requestAnimationFrame(() => { editor.scrollDOM.scrollTop = kept!.scrollTop; });
    // No celular, focar abriria o teclado por cima do arquivo.
    if (matchMedia("(hover: hover)").matches) editor.focus();
    let closed = false;
    void languageOf(name).load?.().then((loaded) => !closed && editor.dispatch({ effects: language.reconfigure(loaded) }), () => undefined); // Sem as cores, dá para editar igual.
    return () => {
      closed = true;
      // Fechado de vez, ou ao sair da conta, não fica nada.
      if (hasTab(id)) editorStates.set(id, { state: editor.state.toJSON(HISTORY), scrollTop: editor.scrollDOM.scrollTop });
      editor.destroy();
    };
  }, [id, name]);

  // Um texto que veio de fora: descartar ou uma versão anterior. Entra no desfazer.
  useEffect(() => {
    if (value === shown.current) return;
    shown.current = value;
    view.current!.dispatch({ changes: { from: 0, to: view.current!.state.doc.length, insert: value } });
  }, [value]);
  useEffect(() => { view.current!.dispatch({ effects: parts.current.wrap.reconfigure(wrap ? EditorView.lineWrapping : []) }); }, [wrap, id, name]);
  useEffect(() => {
    const { compare } = parts.current;
    // Tirar antes de pôr: sem isso, ele continuaria comparando com o original de antes.
    view.current!.dispatch({ effects: compare.reconfigure([]) });
    if (comparing) view.current!.dispatch({ effects: compare.reconfigure(unifiedMergeView({ original, mergeControls: revertButton, collapseUnchanged: { margin: 3, minSize: 8 } })) });
  }, [comparing, original, id, name]);
  useEffect(() => { view.current!.dispatch({ effects: setCommitted.of(committed) }); }, [committed, id, name]);

  useEffect(() => {
    if (!jump || done.has(jump)) return;
    done.add(jump);
    const { doc } = view.current!.state;
    // O texto pode ter mudado depois da busca.
    const line = doc.line(Math.min(jump.line, doc.lines));
    const from = Math.min(line.from + (jump.column ?? 1) - 1, line.to);
    const to = Math.min(from + (jump.length ?? 0), line.to);
    view.current!.dispatch({ selection: { anchor: from, head: to }, effects: EditorView.scrollIntoView(from, { y: "center" }) });
    view.current!.focus();
  }, [jump, id, name]);

  return <div ref={host} className="editor-body" />;
}

/** Em cada trecho mudado, só voltar ao que era. Aceitar não faria nada: é salvar que grava. */
function revertButton(type: "reject" | "accept", action: (event: MouseEvent) => void): HTMLElement {
  if (type === "accept") return document.createElement("span");
  const button = document.createElement("button");
  button.type = "button";
  button.className = "revert";
  button.textContent = "Voltar";
  button.title = "Voltar este trecho";
  button.onmousedown = action;
  return button;
}

import { Chunk } from "@codemirror/merge";
import { RangeSet, StateEffect, StateField, Text, type EditorState, type Extension } from "@codemirror/state";
import { gutter, GutterMarker } from "@codemirror/view";

/** Um arquivo enorme e todo diferente não pode travar a digitação: a comparação fica menos exata. */
const LIMITS = { scanLimit: 500, timeout: 50 };

class Mark extends GutterMarker {
  override readonly elementClass: string;
  constructor(kind: "added" | "changed" | "deleted") {
    super();
    this.elementClass = `cm-git-${kind}`;
  }
}
const ADDED = new Mark("added");
const CHANGED = new Mark("changed");
const DELETED = new Mark("deleted");

interface Changes {
  committed?: Text;
  chunks: readonly Chunk[];
  marks: RangeSet<GutterMarker>;
}
const NOTHING: Changes = { chunks: [], marks: RangeSet.empty };

/** Diz ao editor como o arquivo estava no último commit. */
export const setCommitted = StateEffect.define<string | undefined>();

function markOf(doc: Text, chunks: readonly Chunk[]): RangeSet<GutterMarker> {
  const marks = [];
  for (const { fromA, toA, fromB, toB } of chunks) {
    // Linhas que saíram ficam marcadas em cima da que veio para o lugar delas.
    if (fromB === toB) marks.push(DELETED.range(doc.lineAt(Math.min(fromB, doc.length)).from));
    for (let at = fromB; at < toB && at <= doc.length; at = doc.lineAt(at).to + 1) marks.push((fromA === toA ? ADDED : CHANGED).range(at));
  }
  return RangeSet.of(marks, true);
}

const changes = StateField.define<Changes>({
  create: () => NOTHING,
  update(old, transaction) {
    const { newDoc: doc } = transaction;
    const said = transaction.effects.find((effect) => effect.is(setCommitted));
    if (said) {
      if (said.value === undefined) return NOTHING;
      const committed = Text.of(said.value.split("\n"));
      const chunks = Chunk.build(committed, doc, LIMITS);
      return { committed, chunks, marks: markOf(doc, chunks) };
    }
    if (!transaction.docChanged || !old.committed) return old;
    const chunks = Chunk.updateB(old.chunks, old.committed, doc, transaction.changes, LIMITS);
    return { committed: old.committed, chunks, marks: markOf(doc, chunks) };
  },
});

/** Uma faixa ao lado dos números, nas linhas que mudaram desde o último commit. */
export const committedGutter: Extension = [changes, gutter({ class: "cm-git", markers: (view) => view.state.field(changes).marks })];

/** A linha do trecho mudado que vem depois, ou antes, do cursor. Depois do último, volta ao primeiro. */
export function nextChange(state: EditorState, step: -1 | 1): number | undefined {
  const starts = state.field(changes).chunks.map(({ fromB }) => state.doc.lineAt(Math.min(fromB, state.doc.length)).number);
  const here = state.doc.lineAt(state.selection.main.head).number;
  return step > 0 ? starts.find((line) => line > here) ?? starts[0] : starts.findLast((line) => line < here) ?? starts.at(-1);
}

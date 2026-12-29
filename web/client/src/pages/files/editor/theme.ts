import { HighlightStyle, syntaxHighlighting } from "@codemirror/language";
import { EditorView } from "@codemirror/view";
import { tags as t } from "@lezer/highlight";

const tone = (color: string, share: number) => `color-mix(in srgb, var(${color}) ${share}%, transparent)`;

/** As cores vêm de styles/tokens.css, que também valem aqui dentro, então o editor segue o tema. */
const look = EditorView.theme({
  "&": { height: "100%", background: "var(--page)", color: "var(--ink)", fontSize: "var(--code-size)" },
  "&.cm-focused": { outline: "none" },
  ".cm-scroller": { fontFamily: "var(--mono)", lineHeight: "1.6", scrollbarWidth: "thin", scrollbarColor: "var(--rule-strong) transparent" },
  ".cm-content": { padding: "8px 0 40vh", caretColor: "var(--link)" },
  ".cm-line": { padding: "0 16px 0 10px" },
  ".cm-cursor, .cm-dropCursor": { borderLeft: "2px solid var(--link)" },
  ".cm-gutters": { border: "0", background: "var(--page)", color: tone("--ink-2", 75) },
  ".cm-lineNumbers .cm-gutterElement": { minWidth: "44px", padding: "0 6px 0 14px" },
  ".cm-activeLine": { background: tone("--ink", 4) },
  ".cm-activeLineGutter": { background: tone("--ink", 4), color: "var(--ink)" },
  "& > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, &.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, & ::selection": { background: tone("--link", 28) },
  ".cm-selectionMatch": { background: tone("--link", 14) },
  "&.cm-focused .cm-matchingBracket": { background: tone("--link", 24), outline: "0" },
  "&.cm-focused .cm-nonmatchingBracket": { background: tone("--bad", 24) },
  ".cm-searchMatch": { background: tone("--wait", 30), borderRadius: "2px" },
  ".cm-searchMatch.cm-searchMatch-selected": { background: tone("--wait", 65) },
  ".cm-foldGutter .cm-gutterElement": { width: "16px", color: "var(--ink-2)", cursor: "pointer" },
  ".cm-foldPlaceholder": { margin: "0 4px", padding: "0 6px", border: "0", background: "var(--raised)", color: "var(--ink-2)" },
  ".cm-git .cm-gutterElement": { width: "3px" },
  ".cm-git .cm-git-added": { background: "var(--good)" },
  ".cm-git .cm-git-changed": { background: "var(--link)" },
  ".cm-git .cm-git-deleted": { boxShadow: "inset 0 3px var(--bad)" },
  ".cm-specialChar": { color: "var(--bad)" },

  ".cm-panels": { background: "var(--well)", color: "var(--ink)", fontFamily: "var(--sans)" },
  ".cm-panels.cm-panels-top": { borderBottom: "1px solid var(--rule)" },
  ".cm-panels.cm-panels-bottom": { borderTop: "1px solid var(--rule)" },
  ".cm-panel.cm-search, .cm-dialog": { padding: "8px 40px 8px 12px", fontSize: "13px" },
  ".cm-panel.cm-search label": { display: "inline-flex", alignItems: "center", gap: "4px", margin: "3px 10px 3px 2px", color: "var(--ink-2)", fontSize: "12.5px" },
  ".cm-panel input[type=checkbox]": { accentColor: "var(--action)", margin: "0" },
  ".cm-textfield": { minHeight: "30px", margin: "3px 6px 3px 0", padding: "3px 10px", border: "1px solid var(--rule-strong)", borderRadius: "6px", background: "var(--panel)", color: "var(--ink)", fontSize: "13px" },
  ".cm-textfield:focus": { borderColor: "var(--link)", outline: `2px solid ${tone("--link", 25)}` },
  ".cm-button": { minHeight: "30px", margin: "3px 4px 3px 0", padding: "3px 11px", border: "1px solid var(--rule-strong)", borderRadius: "6px", background: "var(--panel)", backgroundImage: "none", color: "var(--ink)", font: "600 12.5px var(--sans)", cursor: "pointer" },
  ".cm-button:hover, .cm-button:active": { background: "var(--raised)", backgroundImage: "none" },
  ".cm-panel.cm-search [name=close], .cm-dialog-close": { top: "8px", right: "10px", width: "28px", height: "28px", borderRadius: "6px", color: "var(--ink-2)", fontSize: "18px", cursor: "pointer" },
  ".cm-panel.cm-search [name=close]:hover, .cm-dialog-close:hover": { background: "var(--raised)", color: "var(--ink)" },

  ".cm-tooltip": { overflow: "hidden", border: "1px solid var(--rule-strong)", borderRadius: "8px", background: "var(--panel)", color: "var(--ink)", boxShadow: "var(--shadow)" },
  ".cm-tooltip.cm-tooltip-autocomplete > ul": { fontFamily: "var(--mono)", fontSize: "12.5px" },
  ".cm-tooltip.cm-tooltip-autocomplete > ul > li": { padding: "4px 10px" },
  ".cm-tooltip-autocomplete ul li[aria-selected]": { background: tone("--link", 20), color: "var(--ink)" },
  ".cm-diagnostic": { padding: "7px 12px", fontFamily: "var(--sans)", fontSize: "12.5px" },
  ".cm-diagnostic-error": { borderLeft: "3px solid var(--bad)" },

  ".cm-changedLine, .cm-insertedLine, .cm-inlineChangedLine": { background: `${tone("--good", 11)} !important` },
  "&.cm-merge-b .cm-changedText, .cm-changedText": { background: `${tone("--good", 26)} !important`, borderRadius: "2px" },
  ".cm-deletedChunk": { padding: "0 16px 0 10px", background: `${tone("--bad", 10)} !important` },
  ".cm-deletedChunk .cm-deletedText, .cm-deletedText": { background: `${tone("--bad", 24)} !important`, borderRadius: "2px" },
  ".cm-deletedChunk .cm-chunkButtons": { insetInlineEnd: "12px" },
  "&.cm-merge-b .cm-changedLineGutter, .cm-changedLineGutter": { background: "var(--good)" },
  "&.cm-merge-b .cm-deletedLineGutter, .cm-deletedLineGutter": { background: "var(--bad)" },
  ".cm-collapsedLines": { padding: "4px 12px", background: "var(--well)", backgroundImage: "none", color: "var(--link)", fontFamily: "var(--sans)", fontSize: "12.5px" },
  // O tema da biblioteca pinta o texto de branco.
  ".cm-deletedChunk .cm-chunkButtons .revert, .revert": { padding: "1px 9px", border: "1px solid var(--rule-strong)", borderRadius: "5px", background: "var(--panel) !important", color: "var(--ink) !important", font: "600 12px/18px var(--sans)", cursor: "pointer" },
  ".revert:hover": { background: "var(--raised)" },
});

const colors = HighlightStyle.define([
  { tag: [t.comment, t.meta], color: "var(--code-comment)", fontStyle: "italic" },
  { tag: [t.keyword, t.operatorKeyword, t.modifier, t.controlKeyword], color: "var(--code-keyword)" },
  { tag: [t.string, t.special(t.string), t.regexp], color: "var(--code-string)" },
  { tag: [t.number, t.bool, t.null, t.atom, t.unit, t.color], color: "var(--code-number)" },
  { tag: [t.function(t.variableName), t.function(t.propertyName), t.labelName], color: "var(--code-function)" },
  { tag: [t.typeName, t.className, t.namespace, t.tagName, t.heading], color: "var(--code-type)" },
  { tag: [t.propertyName, t.attributeName, t.definition(t.propertyName), t.special(t.variableName)], color: "var(--code-name)" },
  { tag: [t.operator, t.punctuation, t.bracket], color: "var(--ink-2)" },
  { tag: t.heading, fontWeight: "600" },
  { tag: t.strong, fontWeight: "600" },
  { tag: t.emphasis, fontStyle: "italic" },
  { tag: [t.link, t.url], color: "var(--link)", textDecoration: "underline" },
  { tag: t.invalid, color: "var(--bad)" },
]);

export const theme = [look, syntaxHighlighting(colors)];

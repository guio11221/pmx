import fs from "node:fs";
import path from "node:path";

/** As cores do painel. Os temas da IDE saem delas, para os dois terem sempre o mesmo visual. */
const TOKENS = path.join(import.meta.dirname, "..", "web", "client", "src", "styles", "tokens.css");
/** O tema da base que cuida do que não está aqui, a partir da pasta "themes" da nossa extensão. */
const BASES = { dark: "../../theme-defaults/themes/2026-dark.json", light: "../../theme-defaults/themes/2026-light.json" };
export const THEMES = { dark: "PMX Escuro", light: "PMX Claro" };

export type Mode = "dark" | "light";
type Colors = Record<string, string>;

/** Lê "--page: light-dark(#ffffff, #141c25);" e "--side: #0e151d;". */
export function readTokens(css: string, mode: Mode): Colors {
  const colors: Colors = {};
  for (const [, name, light, dark, only] of css.matchAll(/--([\w-]+):\s*(?:light-dark\((#[0-9a-f]{6}),\s*(#[0-9a-f]{6})\)|(#[0-9a-f]{6}));/gi)) colors[name!] = (only ?? (mode === "dark" ? dark : light))!;
  return colors;
}

export function buildTheme(css: string, mode: Mode): object {
  const all = readTokens(css, mode);
  const get = (name: string): string => {
    const color = all[name];
    if (!color) throw new Error(`A cor --${name} não está mais em tokens.css, e o tema da IDE a usa.`);
    return color;
  };
  /** A mesma cor, deixando passar o que está atrás. */
  const soft = (name: string, percent: number): string => get(name) + Math.round(percent * 2.55).toString(16).padStart(2, "0");
  // O menu do painel é mais escuro que o resto. No tema claro da IDE, ele acompanha as listas.
  const frame = get(mode === "dark" ? "side" : "canvas");
  // Branco sobre o verde da marca não daria para ler.
  const green = readTokens(css, "light").good!;
  const [page, canvas, panel, raised, rule, strong, ink, ink2, link, action, good, wait, bad, brand] = ["page", "canvas", "panel", "raised", "rule", "rule-strong", "ink", "ink-2", "link", "action", "good", "wait", "bad", "brand"].map(get) as [string, string, string, string, string, string, string, string, string, string, string, string, string, string];

  const colors: Colors = {};
  const paint = (color: string, names: string) => names.trim().split(/\s+/).forEach((name) => (colors[name] = color));
  paint(frame, "activityBar.background titleBar.activeBackground titleBar.inactiveBackground statusBar.background statusBar.noFolderBackground statusBar.debuggingBackground editorGroupHeader.tabsBackground tab.inactiveBackground tab.unfocusedInactiveBackground");
  paint(canvas, "sideBar.background sideBarSectionHeader.background panel.background auxiliaryBar.background terminal.background output.background");
  paint(page, "editor.background editorGutter.background editorPane.background tab.activeBackground tab.unfocusedActiveBackground breadcrumb.background editorStickyScroll.background minimap.background notebook.editorBackground");
  paint(panel, "menu.background quickInput.background editorWidget.background editorSuggestWidget.background editorHoverWidget.background editorStickyScrollHover.background notifications.background notificationCenterHeader.background dropdown.background dropdown.listBackground input.background checkbox.background commandCenter.background breadcrumbPicker.background debugToolBar.background peekViewEditor.background peekViewResult.background peekViewTitle.background textCodeBlock.background textPreformat.background textBlockQuote.background");
  paint(rule, "activityBar.border sideBar.border sideBarSectionHeader.border titleBar.border statusBar.border panel.border panelSection.border panelSectionHeader.border editorGroup.border editorGroupHeader.tabsBorder editorGroupHeader.border tab.border menu.separatorBackground textBlockQuote.border textSeparator.foreground editorRuler.foreground editorIndentGuide.background1 editorOverviewRuler.border editorStickyScroll.border tree.indentGuidesStroke commandCenter.border notifications.border pickerGroup.border settings.headerBorder");
  paint(strong, "menu.border widget.border editorWidget.border editorSuggestWidget.border editorHoverWidget.border quickInput.border dropdown.border input.border checkbox.border notificationToast.border notificationCenter.border peekView.border button.border button.secondaryBorder editorIndentGuide.activeBackground1");
  paint(ink, "foreground editor.foreground sideBar.foreground sideBarTitle.foreground sideBarSectionHeader.foreground activityBar.foreground titleBar.activeForeground tab.activeForeground menu.foreground menu.selectionForeground menubar.selectionForeground quickInput.foreground editorWidget.foreground editorSuggestWidget.foreground editorHoverWidget.foreground notifications.foreground dropdown.foreground input.foreground checkbox.foreground commandCenter.foreground commandCenter.activeForeground panelTitle.activeForeground list.activeSelectionForeground list.inactiveSelectionForeground list.hoverForeground list.focusForeground breadcrumb.focusForeground breadcrumb.activeSelectionForeground button.secondaryForeground editorLineNumber.activeForeground terminal.foreground statusBar.debuggingForeground peekViewTitleLabel.foreground settings.headerForeground textPreformat.foreground");
  paint(ink2, "descriptionForeground icon.foreground activityBar.inactiveForeground titleBar.inactiveForeground tab.inactiveForeground tab.unfocusedInactiveForeground statusBar.foreground statusBar.noFolderForeground panelTitle.inactiveForeground breadcrumb.foreground input.placeholderForeground editorCodeLens.foreground disabledForeground peekViewTitleDescription.foreground editorLineNumber.foreground");
  paint(link, "focusBorder textLink.foreground textLink.activeForeground editorLink.activeForeground list.highlightForeground editorSuggestWidget.highlightForeground editorCursor.foreground terminalCursor.foreground progressBar.background list.focusOutline pickerGroup.foreground notificationLink.foreground");
  paint(brand, "activityBar.activeBorder activityBarTop.activeBorder tab.activeBorderTop panelTitle.activeBorder");
  paint(action, "button.background badge.background activityBarBadge.background inputOption.activeBorder");
  paint("#ffffff", "button.foreground badge.foreground activityBarBadge.foreground statusBarItem.remoteForeground statusBarItem.errorForeground");
  paint(green, "statusBarItem.remoteBackground");
  // O vermelho do tema claro é o que aceita texto branco.
  paint(readTokens(css, "light").bad!, "statusBarItem.errorBackground");
  paint(raised, "button.secondaryBackground list.inactiveSelectionBackground tab.hoverBackground");
  paint(strong, "button.secondaryHoverBackground");
  paint(soft("action", 82), "button.hoverBackground");
  paint(soft("ink", 5), "list.hoverBackground editor.lineHighlightBackground statusBarItem.hoverBackground toolbar.hoverBackground commandCenter.activeBackground menubar.selectionBackground activityBar.activeBackground");
  paint(soft("link", 20), "list.activeSelectionBackground list.focusBackground quickInputList.focusBackground menu.selectionBackground editorSuggestWidget.selectedBackground inputOption.activeBackground editorBracketMatch.background peekViewResult.selectionBackground");
  paint(soft("link", 28), "editor.selectionBackground terminal.selectionBackground");
  paint(soft("link", 14), "editor.inactiveSelectionBackground editor.selectionHighlightBackground editor.wordHighlightBackground editor.wordHighlightStrongBackground list.dropBackground");
  paint(soft("wait", 30), "editor.findMatchHighlightBackground peekViewEditor.matchHighlightBackground peekViewResult.matchHighlightBackground terminal.findMatchHighlightBackground");
  paint(soft("wait", 60), "editor.findMatchBackground terminal.findMatchBackground");
  paint(soft("ink-2", 35), "scrollbarSlider.background");
  paint(soft("ink-2", 55), "scrollbarSlider.hoverBackground scrollbarSlider.activeBackground");
  paint("#00000000", "menu.selectionBorder editorBracketMatch.border editorGroupHeader.tabsBorder button.border");
  paint(good, "testing.iconPassed charts.green editorGutter.addedBackground gitDecoration.addedResourceForeground gitDecoration.untrackedResourceForeground terminal.ansiGreen terminal.ansiBrightGreen editorOverviewRuler.addedForeground");
  paint(wait, "charts.yellow charts.orange editorWarning.foreground list.warningForeground notificationsWarningIcon.foreground problemsWarningIcon.foreground terminal.ansiYellow terminal.ansiBrightYellow editorOverviewRuler.warningForeground");
  paint(bad, "testing.iconFailed charts.red errorForeground editorError.foreground list.errorForeground notificationsErrorIcon.foreground problemsErrorIcon.foreground editorGutter.deletedBackground gitDecoration.deletedResourceForeground gitDecoration.conflictingResourceForeground terminal.ansiRed terminal.ansiBrightRed editorOverviewRuler.errorForeground editorOverviewRuler.deletedForeground");
  paint(link, "charts.blue notificationsInfoIcon.foreground problemsInfoIcon.foreground editorInfo.foreground editorGutter.modifiedBackground gitDecoration.modifiedResourceForeground terminal.ansiBlue terminal.ansiBrightBlue editorOverviewRuler.modifiedForeground");
  paint(get("code-keyword"), "charts.purple terminal.ansiMagenta terminal.ansiBrightMagenta");
  paint(get("code-type"), "terminal.ansiCyan terminal.ansiBrightCyan");
  paint(soft("good", 11), "diffEditor.insertedLineBackground");
  paint(soft("good", 24), "diffEditor.insertedTextBackground");
  paint(soft("bad", 10), "diffEditor.removedLineBackground");
  paint(soft("bad", 22), "diffEditor.removedTextBackground");

  return { name: THEMES[mode], type: mode, include: BASES[mode], semanticHighlighting: true, colors, tokenColors: codeColors(get), semanticTokenColors: symbolColors(get) };
}

/** O código com as cores do editor do painel. Entre duas regras, vale a mais específica. */
function codeColors(get: (name: string) => string): object[] {
  const rule = (color: string, scope: string, fontStyle?: string) => ({ scope: scope.trim().split(/,\s*/), settings: { foreground: get(color), ...(fontStyle && { fontStyle }) } });
  return [
    rule("ink", "source, variable, variable.other.readwrite, variable.parameter, meta.embedded"),
    rule("code-comment", "comment, punctuation.definition.comment, meta.preprocessor", "italic"),
    rule("code-keyword", "keyword, storage, storage.type, storage.modifier, keyword.control, keyword.operator.new, keyword.operator.expression, keyword.operator.logical.python, variable.language"),
    rule("code-string", "string, string.regexp, punctuation.definition.string, markup.inline.raw, constant.character.escape"),
    rule("code-number", "constant.numeric, constant.language, constant.other.color, keyword.other.unit, support.constant.color, support.constant.property-value"),
    rule("code-function", "entity.name.function, support.function, meta.function-call.generic, entity.name.label, variable.function"),
    rule("code-type", "entity.name.type, entity.name.class, entity.other.inherited-class, entity.name.namespace, entity.name.tag, support.class, support.type, storage.type.cs, storage.type.java"),
    rule("code-type", "markup.heading, entity.name.section", "bold"),
    rule("code-name", "variable.other.property, variable.other.object.property, meta.object-literal.key, support.type.property-name, entity.other.attribute-name, entity.name.tag.yaml, variable.other.constant.property"),
    rule("ink-2", "keyword.operator, punctuation, meta.brace, punctuation.definition.tag"),
    rule("link", "markup.underline.link, string.other.link"),
    rule("good", "markup.inserted"),
    rule("bad", "markup.deleted, invalid"),
    { scope: ["markup.bold"], settings: { fontStyle: "bold" } },
    { scope: ["markup.italic"], settings: { fontStyle: "italic" } },
  ];
}

/** O que a linguagem sabe sobre cada nome, e as regras acima só adivinham. */
function symbolColors(get: (name: string) => string): object {
  const [name, type, call, text] = ["code-name", "code-type", "code-function", "ink"].map(get);
  return { property: name, enumMember: name, class: type, interface: type, type, enum: type, typeParameter: type, namespace: type, function: call, method: call, variable: text, parameter: text };
}

/** Grava os dois temas na extensão que vai para dentro da IDE. */
export function addThemes(extension: string): void {
  const css = fs.readFileSync(TOKENS, "utf8");
  const folder = path.join(extension, "themes");
  fs.mkdirSync(folder, { recursive: true });
  for (const mode of ["dark", "light"] as const) {
    if (!fs.existsSync(path.join(folder, BASES[mode]))) throw new Error(`A base mudou de lugar o tema ${BASES[mode]}.`);
    fs.writeFileSync(path.join(folder, `${mode}.json`), JSON.stringify(buildTheme(css, mode), null, 2));
  }
}

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { buildTheme, readTokens, THEMES, type Mode } from "../theme.ts";

const root = path.join(import.meta.dirname, "..");
const css = fs.readFileSync(path.join(root, "../web/client/src/styles/tokens.css"), "utf8");
const { contributes } = JSON.parse(fs.readFileSync(path.join(root, "extension/package.json"), "utf8")) as { contributes: { themes: Array<{ id: string }>; configurationDefaults: Record<string, unknown> } };
const MODES: Mode[] = ["dark", "light"];
const themeOf = (mode: Mode) => buildTheme(css, mode) as { colors: Record<string, string>; tokenColors: Array<{ settings: { foreground?: string } }> };

/** De 1 a 21, como a WCAG mede. */
function contrast(a: string, b: string): number {
  const light = (hex: string) => {
    const [r, g, blue] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)) as [number, number, number];
    return 0.2126 * r + 0.7152 * g + 0.0722 * blue;
  };
  const [high, low] = [light(a), light(b)].sort((x, y) => y - x) as [number, number];
  return (high + 0.05) / (low + 0.05);
}

test("tema: as cores são as do painel, em cada modo", () => {
  assert.deepEqual([readTokens(css, "light").page, readTokens(css, "dark").page, readTokens(css, "light").side], ["#ffffff", "#141c25", "#0e151d"]);
  for (const mode of MODES) assert.equal(themeOf(mode).colors["editor.background"], readTokens(css, mode).page);
  assert.throws(() => buildTheme(":root { --page: #ffffff; }", "dark"), /não está mais em tokens\.css/);
});

test("tema: toda cor é válida, e os nomes são os que a extensão registra", () => {
  for (const mode of MODES) for (const [name, color] of Object.entries(themeOf(mode).colors)) assert.match(color, /^#([0-9a-f]{6}|[0-9a-f]{8})$/i, name);
  assert.deepEqual(contributes.themes.map(({ id }) => id), [THEMES.dark, THEMES.light]);
  assert.deepEqual(["workbench.preferredDarkColorTheme", "workbench.preferredLightColorTheme"].map((name) => contributes.configurationDefaults[name]), [THEMES.dark, THEMES.light]);
});

test("tema: dá para ler os textos sobre o fundo deles", () => {
  const pairs = [["editor.foreground", "editor.background"], ["sideBar.foreground", "sideBar.background"], ["statusBar.foreground", "statusBar.background"], ["tab.inactiveForeground", "tab.inactiveBackground"], ["button.foreground", "button.background"], ["button.secondaryForeground", "button.secondaryBackground"], ["statusBarItem.remoteForeground", "statusBarItem.remoteBackground"], ["statusBarItem.errorForeground", "statusBarItem.errorBackground"], ["activityBarBadge.foreground", "activityBarBadge.background"], ["input.placeholderForeground", "input.background"], ["textLink.foreground", "editor.background"]];
  for (const mode of MODES) {
    const { colors, tokenColors } = themeOf(mode);
    for (const [text, back] of pairs) assert.ok(contrast(colors[text!]!, colors[back!]!) >= 4.5, `${mode}: ${text} sobre ${back}: ${contrast(colors[text!]!, colors[back!]!).toFixed(1)}`);
    for (const { settings } of tokenColors) if (settings.foreground) assert.ok(contrast(settings.foreground, colors["editor.background"]!) >= 4.5, `${mode}: ${settings.foreground}`);
  }
});

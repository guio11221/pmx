/** As 16 cores que os programas usam, na ordem do terminal: as oito normais e as oito fortes. */
const NAMES = ["black", "red", "green", "yellow", "blue", "magenta", "cyan", "white", "brightBlack", "brightRed", "brightGreen", "brightYellow", "brightBlue", "brightMagenta", "brightCyan", "brightWhite"] as const;
type ColorName = (typeof NAMES)[number];

export interface TerminalTheme {
  name: string;
  light: boolean;
  background: string;
  foreground: string;
  /** O cursor, a aba aberta e o que está ligado. */
  accent: string;
  selection: string;
  colors: Record<ColorName, string>;
}

const theme = (name: string, [background, foreground, accent, selection]: [string, string, string, string], colors: string, light = false): TerminalTheme => {
  const all = colors.split(" ");
  return { name, light, background, foreground, accent, selection, colors: Object.fromEntries(NAMES.map((color, i) => [color, `#${all[i]!}`])) as Record<ColorName, string> };
};

export const THEMES = {
  pmx: theme("PMX", ["#0a0f14", "#d9e2ea", "#2ee6a8", "#1f4a63"], "1c2530 ff7391 20cfa0 f5a64a 4fb8ff c79bff 4fd6e0 d7e0e8 6d8093 ff9db1 6eecc9 ffc67d 8ad0ff dcc2ff 8ce9f0 ffffff"),
  tokyo: theme("Tokyo Night", ["#1a1b26", "#c0caf5", "#7aa2f7", "#33467c"], "15161e f7768e 9ece6a e0af68 7aa2f7 bb9af7 7dcfff a9b1d6 565f89 ff899d b0dd7d f0c07c 92b4ff cbb0ff 98dcff c0caf5"),
  dracula: theme("Dracula", ["#282a36", "#f8f8f2", "#bd93f9", "#44475a"], "21222c ff5555 50fa7b f1fa8c bd93f9 ff79c6 8be9fd f8f8f2 6272a4 ff6e6e 69ff94 ffffa5 d6acff ff92df a4ffff ffffff"),
  catppuccin: theme("Catppuccin", ["#1e1e2e", "#cdd6f4", "#cba6f7", "#45475a"], "45475a f38ba8 a6e3a1 f9e2af 89b4fa f5c2e7 94e2d5 bac2de 6c7086 f7a5bc b9ecb5 fbeac5 a6c7fb f8d3ee adeade ffffff"),
  one: theme("One Dark", ["#21252b", "#c5ccd8", "#61afef", "#3e4451"], "282c34 e06c75 98c379 e5c07b 61afef c678dd 56b6c2 abb2bf 6b7484 ef8891 b0d694 f0d197 82c2f7 d795ea 74cbd6 ffffff"),
  nord: theme("Nord", ["#2e3440", "#d8dee9", "#88c0d0", "#4c566a"], "3b4252 bf616a a3be8c ebcb8b 81a1c1 b48ead 88c0d0 e5e9f0 7b88a1 d57780 b5cea0 f2d9a5 98b5d2 c6a3c0 8fbcbb eceff4"),
  gruvbox: theme("Gruvbox", ["#282828", "#ebdbb2", "#fabd2f", "#504945"], "3c3836 fb4934 b8bb26 fabd2f 83a598 d3869b 8ec07c a89984 928374 ff6a55 cdd03f ffcf5c 9dbcb0 e4a2b4 a5d195 ebdbb2"),
  solarized: theme("Solarized", ["#002b36", "#a3b1b1", "#2aa198", "#0b4a59"], "073642 dc322f 859900 b58900 268bd2 d33682 2aa198 eee8d5 657b83 e8605d a0b41a cfa21a 4ea5e2 e0609c 4bbcb3 fdf6e3"),
  phosphor: theme("Fósforo verde", ["#050a06", "#4dfa7b", "#7dffa0", "#17502a"], "0d1a10 e6ff6b 33e86a c4f55a 2fc98a 7df0b0 52f0c0 a8ffc0 2f9950 f2ff9e 7dffa0 dcff8c 5fe8ae a8ffd0 8cffdc e0ffe8"),
  amber: theme("Âmbar", ["#0e0903", "#ffb938", "#ffcf66", "#5a3c08"], "1c1307 ff7a3d e0a52a ffd24d d99a2e ffa95e f0c060 ffd998 a3762a ff9a68 f2bd4c ffe07d edb44f ffc18a ffd68a fff0d0"),
  paper: theme("Claro", ["#ffffff", "#1f2933", "#0a66c2", "#bcdcff"], "24292f c41f3b 116b34 8a5a00 0a62b3 7b3bb8 0a7285 5f6b76 6a7681 a40e26 0a5a2a 704700 08509a 66299f 075c6c 3c464f", true),
  "solarized-light": theme("Solarized claro", ["#fdf6e3", "#4a5e66", "#1c6ea8", "#dfd8c0"], "073642 c92a27 5f6e00 8a6800 1c6ea8 b82a70 1c7a73 7a7766 6a7a80 b0201d 505d00 735600 155b8d 9c1f5d 14655f 3d4f56", true),
} satisfies Record<string, TerminalTheme>;
export type ThemeId = keyof typeof THEMES;

export const CURSORS = { bar: "Barra", block: "Bloco", underline: "Linha" };
export type CursorShape = keyof typeof CURSORS;
export const SPACINGS = { tight: "Junto", usual: "Normal", loose: "Solto" };
export type Spacing = keyof typeof SPACINGS;
export const LINE_HEIGHT: Record<Spacing, number> = { tight: 1, usual: 1.2, loose: 1.4 };

const FALLBACK = '"Cascadia Mono", "JetBrains Mono", Consolas, "DejaVu Sans Mono", ui-monospace, monospace';
/** As letras de terminal mais comuns. Só as que o computador da pessoa tem são oferecidas. */
export const FONTS = ["Cascadia Mono", "Cascadia Code", "JetBrains Mono", "Fira Code", "Source Code Pro", "Hack", "IBM Plex Mono", "SF Mono", "Menlo", "Consolas", "Ubuntu Mono", "DejaVu Sans Mono", "Courier New"];
export const fontFamily = (font: string): string => (FONTS.includes(font) ? `"${font}", ${FALLBACK}` : FALLBACK);

export const FONT_SIZES = { min: 10, max: 22 };

export interface TerminalLook {
  theme: ThemeId;
  /** Vazia, a melhor que houver. */
  font: string;
  fontSize: number;
  spacing: Spacing;
  cursor: CursorShape;
  blink: boolean;
}
export const USUAL_LOOK: TerminalLook = { theme: "pmx", font: "", fontSize: 14, spacing: "usual", cursor: "block", blink: true };

const has = <T extends object>(options: T, id: unknown): id is keyof T => typeof id === "string" && Object.hasOwn(options, id);

/** O que estava guardado, trocando pelo normal o que não valer mais. */
export function lookFrom(saved: unknown): TerminalLook {
  const { theme, font, fontSize, spacing, cursor, blink } = (typeof saved === "object" && saved !== null ? saved : {}) as Record<string, unknown>;
  return {
    theme: has(THEMES, theme) ? theme : USUAL_LOOK.theme,
    font: typeof font === "string" && FONTS.includes(font) ? font : USUAL_LOOK.font,
    fontSize: typeof fontSize === "number" && Number.isFinite(fontSize) ? Math.min(FONT_SIZES.max, Math.max(FONT_SIZES.min, Math.round(fontSize))) : USUAL_LOOK.fontSize,
    spacing: has(SPACINGS, spacing) ? spacing : USUAL_LOOK.spacing,
    cursor: has(CURSORS, cursor) ? cursor : USUAL_LOOK.cursor,
    blink: typeof blink === "boolean" ? blink : USUAL_LOOK.blink,
  };
}

const KEY = "pmx-terminal-look";
/** Onde ficava só o tamanho da letra. */
const OLD_SIZE_KEY = "pmx-terminal-font";

export function savedLook(): TerminalLook {
  try {
    return lookFrom(JSON.parse(localStorage.getItem(KEY) ?? "null") ?? { fontSize: Number(localStorage.getItem(OLD_SIZE_KEY)) || undefined });
  } catch {
    return USUAL_LOOK;
  }
}

export const saveLook = (look: TerminalLook): void => localStorage.setItem(KEY, JSON.stringify(look));

const channels = (color: string): number[] => [1, 3, 5].map((at) => parseInt(color.slice(at, at + 2), 16));

/** `share` da primeira cor, o resto da segunda. */
export function mix(a: string, b: string, share: number): string {
  const other = channels(b);
  return `#${channels(a).map((value, i) => Math.round(value * share + other[i]! * (1 - share)).toString(16).padStart(2, "0")).join("")}`;
}

/** De 1, iguais, a 21, preto no branco. Um texto precisa de 4,5. */
export function contrast(a: string, b: string): number {
  const light = (color: string) => {
    const [red = 0, green = 0, blue = 0] = channels(color).map((value) => (value / 255 <= 0.04045 ? value / 255 / 12.92 : ((value / 255 + 0.055) / 1.055) ** 2.4));
    return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
  };
  const [dark = 0, bright = 0] = [light(a), light(b)].sort((x, y) => x - y);
  return (bright + 0.05) / (dark + 0.05);
}

/** As cores do que fica em volta do texto, tiradas do próprio tema: abas, barras, menus e campos. */
export function chromeOf({ background, foreground, accent, light, colors }: TerminalTheme): Record<`--${string}`, string> {
  const over = (share: number) => mix(foreground, background, share);
  const bar = light ? over(0.05) : mix("#000000", background, 0.28);
  const panel = light ? background : over(0.06);
  // O texto secundário é o mais apagado que ainda dá para ler.
  let share = 0.6;
  while (share < 1 && [background, bar, panel].some((behind) => contrast(over(share), behind) < 4.6)) share += 0.05;
  return {
    "--term": background, "--bar-back": bar, "--panel": panel, "--page": background, "--well": bar, "--raised": over(light ? 0.1 : 0.13), "--rule": over(0.14), "--rule-strong": over(0.28),
    "--ink": foreground, "--ink-2": over(Math.min(1, share)), "--accent": accent, "--on-accent": contrast(accent, background) >= 4.5 ? background : light ? "#ffffff" : "#000000",
    "--link": accent, "--good": colors.green, "--wait": colors.yellow, "--bad": colors.red,
  };
}

/** Uma cor do tema para cada servidor, para não digitar no errado. O vermelho fica para os problemas. */
export function serverColor({ colors }: TerminalTheme, position: number): string {
  return [colors.cyan, colors.yellow, colors.magenta, colors.blue, colors.green][position % 5]!;
}

/** O título que o programa escolheu, sem o caminho e o ".exe" com que o Windows o anuncia. */
export function programTitle(title: string | undefined): string | undefined {
  const program = /^(?:.*: )?[A-Za-z]:\\(?:.*\\)?([^\\]+)\.exe\s*$/i.exec(title ?? "")?.[1];
  if (!program) return title;
  return /^powershell$/i.test(program) ? "PowerShell" : program;
}

/** O que o shell diz de si, como "root@loja: /var/www", separado em quem e onde. */
export function shellPlace(title: string | undefined): { who: string; folder: string } | undefined {
  const found = /^([^\s@:]+@[^\s@:]+):\s*(\S.*)$/.exec(title ?? "");
  return found ? { who: found[1]!, folder: found[2]! } : undefined;
}

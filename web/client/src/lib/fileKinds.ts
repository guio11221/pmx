import type { IconName } from "@/components/Icon.tsx";

export type FileKind = "code" | "style" | "config" | "text" | "image" | "archive" | "data" | "other";

const KINDS: Array<[FileKind, RegExp]> = [
  ["config", /^\.|\.(json5?|jsonc|ya?ml|toml|ini|conf|cfg|env|lock|properties|service)$|^(dockerfile|makefile|procfile|caddyfile)/i],
  ["code", /\.([cm]?[jt]sx?|vue|svelte|astro|py|php|rb|go|rs|java|kt|cs|c|h|cpp|sh|bash|zsh|ps1|bat|cmd|html?|xml|prisma|graphql|sql)$/i],
  ["style", /\.(css|s[ac]ss|less)$/i],
  ["image", /\.(png|jpe?g|gif|webp|avif|ico|bmp|svg)$/i],
  ["archive", /\.(zip|t?gz|tar|rar|7z|bz2|xz|zst|jar)$/i],
  ["data", /\.(db|sqlite3?|dump|bak|csv|tsv|parquet)$/i],
  ["text", /\.(md|mdx|txt|log|rst|pdf|docx?)$|^(readme|license|changelog)/i],
];
const ICONS: Record<FileKind, IconName> = { code: "code", style: "code", config: "settings", text: "logs", image: "image", archive: "archive", data: "database", other: "file" };

/** O tipo pelo nome. Começar com ponto diz pouco: um .eslintrc.js é código, e só sem outro tipo vale como configuração. */
export function kindOf(name: string): FileKind {
  const found = KINDS.filter(([, pattern]) => pattern.test(name)).map(([kind]) => kind);
  return (name.startsWith(".") && found[1]) || found[0] || "other";
}
export const iconOf = (name: string): IconName => ICONS[kindOf(name)];

const IMAGE_TYPES: Record<string, string> = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp", avif: "image/avif", ico: "image/x-icon", bmp: "image/bmp" };
/** O tipo de uma imagem que o navegador mostra. O SVG é texto, e abre no editor. */
export const imageTypeOf = (name: string): string | undefined => IMAGE_TYPES[name.split(".").at(-1)!.toLowerCase()];

/** Como o arquivo recua as linhas. Sem nenhuma recuada, dois espaços. */
export function indentOf(text: string): string {
  const steps = new Map<string, number>();
  let last = 0;
  for (const line of text.split("\n", 2000)) {
    if (!line.trim()) continue;
    if (line.startsWith("\t")) {
      steps.set("\t", (steps.get("\t") ?? 0) + 1);
      continue;
    }
    const depth = line.length - line.trimStart().length;
    const step = depth - last;
    if (step === 2 || step === 4 || step === 8) steps.set(" ".repeat(step), (steps.get(" ".repeat(step)) ?? 0) + 1);
    last = depth;
  }
  return [...steps].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "  ";
}

import type { Extension } from "@codemirror/state";
import type { StreamParser } from "@codemirror/language";

interface Language {
  name: string;
  /** Vem só quando um arquivo dela é aberto. */
  load?: () => Promise<Extension>;
}

const stream = async (parser: Promise<StreamParser<unknown>>): Promise<Extension> => {
  const { StreamLanguage } = await import("@codemirror/language");
  return StreamLanguage.define(await parser);
};
const script = (jsx: boolean, typescript: boolean) => () => import("@codemirror/lang-javascript").then((m) => m.javascript({ jsx, typescript }));
const properties = () => stream(import("@codemirror/legacy-modes/mode/properties").then((m) => m.properties));

const LANGUAGES: Array<[RegExp, Language]> = [
  [/^\.env($|\.)/i, { name: ".env", load: properties }],
  [/^dockerfile|\.dockerfile$/i, { name: "Dockerfile", load: () => stream(import("@codemirror/legacy-modes/mode/dockerfile").then((m) => m.dockerFile)) }],
  [/nginx.*|\.conf$/i, { name: "Nginx", load: () => stream(import("@codemirror/legacy-modes/mode/nginx").then((m) => m.nginx)) }],
  [/\.[cm]?ts$/i, { name: "TypeScript", load: script(false, true) }],
  [/\.tsx$/i, { name: "TypeScript", load: script(true, true) }],
  [/\.([cm]?js|jsx)$/i, { name: "JavaScript", load: script(true, false) }],
  [/\.(json5?|jsonc|webmanifest)$/i, { name: "JSON", load: () => import("@codemirror/lang-json").then((m) => m.json()) }],
  [/\.(html?|vue|svelte|astro)$/i, { name: "HTML", load: () => import("@codemirror/lang-html").then((m) => m.html()) }],
  [/\.(css|scss|less)$/i, { name: "CSS", load: () => import("@codemirror/lang-css").then((m) => m.css()) }],
  [/\.mdx?$/i, { name: "Markdown", load: () => import("@codemirror/lang-markdown").then((m) => m.markdown()) }],
  [/\.ya?ml$/i, { name: "YAML", load: () => import("@codemirror/lang-yaml").then((m) => m.yaml()) }],
  [/\.(sql|prisma)$/i, { name: "SQL", load: () => import("@codemirror/lang-sql").then((m) => m.sql({ dialect: m.PostgreSQL })) }],
  [/\.py$/i, { name: "Python", load: () => import("@codemirror/lang-python").then((m) => m.python()) }],
  [/\.php$/i, { name: "PHP", load: () => import("@codemirror/lang-php").then((m) => m.php()) }],
  [/\.(xml|svg)$/i, { name: "XML", load: () => import("@codemirror/lang-xml").then((m) => m.xml()) }],
  [/\.(sh|bash|zsh)$|^\.(bashrc|profile|bash_profile|zshrc)$/i, { name: "Shell", load: () => stream(import("@codemirror/legacy-modes/mode/shell").then((m) => m.shell)) }],
  [/\.toml$/i, { name: "TOML", load: () => stream(import("@codemirror/legacy-modes/mode/toml").then((m) => m.toml)) }],
  [/\.(ini|cfg|properties|service|npmrc|editorconfig|gitconfig)$|^\.(npmrc|editorconfig|gitconfig)$/i, { name: "INI", load: properties }],
];

export const languageOf = (name: string): Language => LANGUAGES.find(([pattern]) => pattern.test(name))?.[1] ?? { name: "Texto" };

/** Se dá para apontar um erro no JSON. Estes aceitam comentários, que não são erro. */
export const isStrictJson = (name: string): boolean => /\.json$/i.test(name) && !/^(ts|js)config|^\.|settings/i.test(name);

/** "inside": é o próprio painel. "outside": abre no programa certo do computador. "blocked": não abre. */
export type LinkPlace = "inside" | "outside" | "blocked";

const EDITORS = ["vscode:", "vscode-insiders:", "cursor:"];

/** Para onde vai um link da página. Um endereço pode iniciar qualquer programa do computador, então só passam os que o painel usa. */
export function placeOf(link: string, panel: string): LinkPlace {
  if (!URL.canParse(link)) return "blocked";
  const { protocol, host, origin } = new URL(link);
  if (origin === panel) return "inside";
  if (protocol === "https:" || protocol === "http:" || protocol === "mailto:") return "outside";
  // Os outros endereços de um editor falam com as extensões dele. O painel só abre arquivos e pastas.
  return EDITORS.includes(protocol) && (host === "file" || host === "vscode-remote") ? "outside" : "blocked";
}

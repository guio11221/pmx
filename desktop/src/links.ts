/** O começo dos links que o painel gera, que o sistema entrega à IDE. */
export const SCHEME = "pmx";
/** O endereço da página que vem com a IDE. */
export const PAGE = "pmx-page://ide";

export interface OpenLink {
  /** A origem do painel, como "https://pmx.exemplo.com". */
  panel: string;
  code: string;
}

/** Lê `pmx://abrir?painel=…&codigo=…`. Qualquer site pode chamar a IDE com um link, então nada nele é de confiança. */
export function parseLink(text: string): OpenLink | undefined {
  if (!URL.canParse(text)) return;
  const { protocol, host, pathname, searchParams } = new URL(text);
  const [panel, code] = [searchParams.get("painel") ?? "", searchParams.get("codigo") ?? ""];
  // Alguns navegadores acrescentam uma barra depois do nome.
  if (protocol !== `${SCHEME}:` || host !== "abrir" || !["", "/"].includes(pathname) || !/^[\w-]{20,200}$/.test(code) || !URL.canParse(panel)) return;
  const url = new URL(panel);
  if ((url.protocol !== "https:" && url.protocol !== "http:") || url.username || url.password) return;
  return { panel: url.origin, code };
}

/** O link entre os argumentos com que o sistema abriu o programa. */
export const linkIn = (args: string[]): string | undefined => args.find((arg) => arg.toLowerCase().startsWith(`${SCHEME}://`));

/** Sem https fora deste computador, o que passa pela rede pode ser lido. */
export function isUnsafe(panel: string): boolean {
  const { protocol, hostname } = new URL(panel);
  return protocol === "http:" && !["localhost", "127.0.0.1", "[::1]"].includes(hostname);
}

export const isPage = (url: string): boolean => url === PAGE || url.startsWith(`${PAGE}/`);

/** O que um link dentro da IDE pode abrir no computador. Um endereço pode iniciar qualquer programa, então só passam sites e email. */
export const opensOutside = (url: string): boolean => URL.canParse(url) && ["https:", "http:", "mailto:"].includes(new URL(url).protocol);

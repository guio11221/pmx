import { marked, type MarkedToken, type Token, type Tokens } from "marked";
import { Fragment, useEffect, useMemo, useState, type ReactNode } from "react";
import { imageTypeOf } from "@/lib/fileKinds.ts";
import { readDataUrl, readWhole, splitPath } from "@/lib/files.ts";
import { resolvePath } from "@/lib/markdownLinks.ts";
import { filesPath } from "@/lib/route.ts";
import { usePanel } from "@/live/PanelContext.ts";

const MAX_IMAGE = 5 * 1024 * 1024;

interface Place {
  machineId: string;
  folder: string;
}

/** Um Markdown pronto. Vira elementos da página um a um, e o HTML dele aparece como texto: nada do arquivo roda no painel. */
export default function MarkdownView({ text, ...place }: Place & { text: string }): ReactNode {
  const tokens = useMemo(() => marked.lexer(text.replace(/^---\n[\s\S]*?\n---\n/, "")), [text]);
  return <article className="markdown"><Inside list={tokens} place={place} /></article>;
}

function Inside({ list = [], place }: { list?: Token[]; place: Place }): ReactNode {
  return list.map((token, i) => <Fragment key={i}>{draw(token as MarkedToken, place)}</Fragment>);
}

function draw(token: MarkedToken, place: Place): ReactNode {
  const inside = "tokens" in token && token.tokens ? <Inside list={token.tokens} place={place} /> : undefined;
  switch (token.type) {
    case "heading": {
      const Title = `h${token.depth}` as "h1";
      return <Title>{inside}</Title>;
    }
    case "paragraph": return <p>{inside}</p>;
    case "text": return inside ?? decode(token.text);
    case "escape": return token.text;
    case "strong": return <strong>{inside}</strong>;
    case "em": return <em>{inside}</em>;
    case "del": return <del>{inside}</del>;
    case "codespan": return <code>{token.text}</code>;
    case "code": return <pre><code>{token.text}</code></pre>;
    case "br": return <br />;
    case "hr": return <hr />;
    case "blockquote": return <blockquote>{inside}</blockquote>;
    case "list": {
      const List = token.ordered ? "ol" : "ul";
      return <List start={token.ordered ? Number(token.start) : undefined}>{token.items.map((item, i) => <Item key={i} item={item} place={place} />)}</List>;
    }
    case "table": return (
      <div className="markdown-table"><table>
        <thead><tr>{token.header.map((cell, i) => <th key={i} style={{ textAlign: cell.align ?? undefined }}><Inside list={cell.tokens} place={place} /></th>)}</tr></thead>
        <tbody>{token.rows.map((row, i) => <tr key={i}>{row.map((cell, n) => <td key={n} style={{ textAlign: cell.align ?? undefined }}><Inside list={cell.tokens} place={place} /></td>)}</tr>)}</tbody>
      </table></div>
    );
    case "link": return <Link href={token.href} place={place}>{inside}</Link>;
    case "image": return <Picture src={token.href} alt={token.text} place={place} />;
    case "html": return /^\s*<!--/.test(token.text) ? null : /^<br\s*\/?>/i.test(token.text) ? <br /> : <span className="muted">{token.text}</span>;
    default: return inside ?? null;
  }
}

function Item({ item, place }: { item: Tokens.ListItem; place: Place }): ReactNode {
  return <li data-task={item.task || undefined}>{item.task && <input type="checkbox" checked={item.checked ?? false} readOnly aria-label={item.checked ? "Feito" : "Por fazer"} />}<Inside list={item.tokens.filter(({ type }) => type !== "checkbox")} place={place} /></li>;
}

/** Um link para a web abre em outra aba; um para outro arquivo do projeto, aqui mesmo. */
function Link({ href, place, children }: { href: string; place: Place; children: ReactNode }): ReactNode {
  if (/^(https?:|mailto:)/i.test(href)) return <a href={href} target="_blank" rel="noopener noreferrer">{children}</a>;
  const path = resolvePath(place.folder, href);
  if (!path) return <span>{children}</span>;
  const { folder, name } = splitPath(path);
  return <a href={filesPath(place.machineId, folder, name)}>{children}</a>;
}

/** Só as imagens do próprio servidor: a política de segurança não deixa buscar as de fora. */
function Picture({ src, alt, place: { machineId, folder } }: { src: string; alt: string; place: Place }): ReactNode {
  const { askFile } = usePanel();
  const [url, setUrl] = useState<string>();
  const path = resolvePath(folder, src);
  const type = path && (/\.svg$/i.test(path) ? "image/svg+xml" : imageTypeOf(path));
  useEffect(() => {
    if (!path || !type) return;
    let stale = false;
    readWhole(askFile, machineId, path, () => undefined, MAX_IMAGE).then((parts) => readDataUrl(new Blob(parts, { type }))).then((read) => !stale && setUrl(read), () => undefined); // Sem ela, fica o texto.
    return () => { stale = true; };
  }, [askFile, machineId, path, type]);
  return url ? <img src={url} alt={alt} /> : <span className="muted">[{alt || "imagem"}]</span>;
}

/** O leitor deixa &amp; e parecidos como estão, porque espera virar HTML. */
const NAMED: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', nbsp: "\u00a0", copy: "©", "#39": "'", mdash: "—", ndash: "–", hellip: "…" };
const decode = (text: string): string => text.replace(/&(#?\w+);/g, (all, name: string) => NAMED[name] ?? all);

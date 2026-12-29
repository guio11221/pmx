import type { ReactNode } from "react";

/** O texto com os trechos buscados em destaque. */
export function Highlight({ text, terms }: { text: string; terms: Array<string | RegExp> }): ReactNode {
  if (!terms.length) return text;
  const pattern = new RegExp(terms.map((t) => (typeof t === "string" ? t.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&") : `(?:${t.source})`)).join("|"), "gi");
  const parts: ReactNode[] = [];
  let done = 0;
  for (const { 0: found, index } of text.matchAll(pattern)) {
    if (!found) continue;
    parts.push(text.slice(done, index), <mark key={index}>{found}</mark>);
    done = index + found.length;
  }
  return <>{parts}{text.slice(done)}</>;
}

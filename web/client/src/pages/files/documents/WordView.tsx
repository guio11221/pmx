import { parseAsync, renderDocument, type HElement } from "docx-preview";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Waiting } from "@/components/Panel.tsx";
import { openShadow, sheetOf } from "./shadow.ts";
import { Zoom } from "./Zoom.tsx";

const CSS = `
.docx-wrapper { display: flex; flex-flow: column; align-items: center; gap: 20px; width: max-content; min-width: 100%; padding: 24px; box-sizing: border-box; background: none; }
.docx-wrapper > section.docx { flex-shrink: 0; margin: 0; background: #fff; color: #000; box-shadow: 0 1px 6px rgb(0 0 0 / 0.28); }
a { color: #0b63c5; }
`;

/** Um documento do Word, com as páginas como no papel. */
export default function WordView({ data }: { data: Uint8Array }): ReactNode {
  const host = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<{ problem?: string; ready?: true }>({});
  const [zoom, setZoom] = useState(1);
  useEffect(() => {
    let stale = false;
    const root = openShadow(host.current!, CSS);
    const styles: CSSStyleSheet[] = [];
    // Sem as fontes de dentro do arquivo e sem páginas da web embutidas: a política de segurança as recusaria.
    const options = { h: createWith(styles), useBase64URL: true, ignoreFonts: true, renderAltChunks: false };
    parseAsync(data, options).then((document) => renderDocument(document, options)).then((nodes) => {
      if (stale) return;
      root.adoptedStyleSheets = [...styles, ...root.adoptedStyleSheets];
      root.append(...nodes);
      setState({ ready: true });
    }).catch(() => !stale && setState({ problem: "Este documento está protegido com senha ou danificado. Baixe-o para ver." }));
    // Um link para dentro do documento mudaria o endereço do painel.
    const onClick = (event: Event) => {
      const link = (event.target as Element).closest?.("a");
      const href = link?.getAttribute("href");
      if (!href?.startsWith("#")) return;
      event.preventDefault();
      root.getElementById(href.slice(1))?.scrollIntoView({ block: "start" });
    };
    root.addEventListener("click", onClick);
    return () => { stale = true; root.removeEventListener("click", onClick); };
  }, [data]);
  // Em uma tela estreita, a página já aparece inteira.
  useLayoutEffect(() => {
    const page = host.current!.shadowRoot?.querySelector<HTMLElement>("section.docx");
    if (state.ready && page) setZoom(Math.max(0.3, Math.min(1, host.current!.parentElement!.clientWidth / (page.offsetWidth + 48))));
  }, [state.ready]);
  return (
    <>
      <div className="doc-bar"><Zoom value={zoom} onChange={setZoom} /><span className="footer-gap" /><span className="muted">Só para ver</span></div>
      {!state.ready && <Waiting problem={state.problem} />}
      <div className="doc-pages" hidden={!state.ready}><div ref={host} style={{ zoom }} /></div>
    </>
  );
}

/** Cria os elementos do documento do jeito que a política de segurança aceita, e só com links para a web. */
function createWith(styles: CSSStyleSheet[]) {
  return function create(item: HElement | Node | string): Node {
    if (typeof item === "string") return document.createTextNode(item);
    if (item instanceof Node) return item;
    const { ns, tagName, className, style, children = [], ...props } = item;
    if (tagName === "#comment") return document.createComment("");
    if (tagName === "style") {
      styles.push(sheetOf(children.filter((c) => typeof c === "string").join("\n")));
      return document.createComment("");
    }
    const parent = tagName === "#fragment" ? document.createDocumentFragment() : ns ? document.createElementNS(ns, tagName) : document.createElement(tagName);
    if (parent instanceof Element) {
      if (className) parent.setAttribute("class", className);
      if (typeof style === "string") (parent as HTMLElement).style.cssText = style;
      else if (style) Object.assign((parent as HTMLElement).style, style);
      for (const [key, value] of Object.entries(props)) if (value !== undefined && key !== "href") (parent as unknown as Record<string, unknown>)[key] = value;
      if (typeof props.href === "string" && /^(https?:|mailto:|#)/i.test(props.href)) {
        parent.setAttribute("href", props.href);
        if (!props.href.startsWith("#")) { parent.setAttribute("target", "_blank"); parent.setAttribute("rel", "noopener noreferrer"); }
      }
    }
    // A biblioteca devolve vazio para o que não sabe desenhar.
    for (const child of children) if (child !== null && child !== undefined) parent.appendChild(create(child));
    return parent;
  };
}

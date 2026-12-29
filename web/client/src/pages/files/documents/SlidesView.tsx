import { useEffect, useState, type ReactNode } from "react";
import type { Slide } from "@/lib/documents/slides.ts";
import { readDataUrl } from "@/lib/files.ts";
import { plural } from "@/lib/format.ts";

/** O texto e as imagens de cada slide, em ordem. */
export function SlidesView({ slides }: { slides: Slide[] }): ReactNode {
  return (
    <>
      <div className="doc-bar"><span>{plural(slides.length, "slide", "slides")}</span><span className="muted">Só o texto e as imagens. Baixe para ver o desenho.</span></div>
      <ol className="doc-slides">
        {slides.map(({ title, lines, images }, i) => (
          <li key={i}>
            <small>{i + 1}</small>
            {title && <h2>{title}</h2>}
            {lines.map(({ text, level }, n) => <p key={n} style={{ marginLeft: level * 18 }}>{text}</p>)}
            {images.map((image, n) => <SlideImage key={n} {...image} />)}
            {!title && !lines.length && !images.length && <p className="muted">Sem texto</p>}
          </li>
        ))}
      </ol>
    </>
  );
}

function SlideImage({ type, data }: Slide["images"][number]): ReactNode {
  const [url, setUrl] = useState<string>();
  // A política de segurança do painel aceita imagens em data:, e não em blob:.
  useEffect(() => { void readDataUrl(new Blob([data as BlobPart], { type })).then(setUrl); }, [type, data]);
  return url && <img src={url} alt="" />;
}

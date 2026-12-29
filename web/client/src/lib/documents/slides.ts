import { elements, first, Parts, unescapeXml } from "./zip.ts";

export interface Slide {
  title: string;
  /** Cada parágrafo, com o nível do recuo. */
  lines: Array<{ text: string; level: number }>;
  images: Array<{ type: string; data: Uint8Array }>;
}

const IMAGES: Record<string, string> = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp" };

/** O texto e as imagens de cada slide de um .pptx. O desenho da página exigiria refazer o PowerPoint. */
export function readSlides(data: Uint8Array): Slide[] {
  const parts = new Parts(data, /^ppt\/(presentation\.xml|_rels\/|slides\/|media\/[^/]+\.(png|jpe?g|gif|webp)$)/i);
  const show = parts.text("ppt/presentation.xml");
  if (!show) throw new Error("Este arquivo não é uma apresentação do PowerPoint.");
  const links = parts.links("ppt/presentation.xml");
  return [...elements(show, "sldId")].map(({ attributes }) => {
    const name = links.get(attributes["r:id"] ?? "") ?? "";
    const xml = parts.text(name);
    const slide: Slide = { title: "", lines: [], images: [] };
    for (const { inner } of elements(xml, "sp")) {
      const lines = [...elements(inner, "p")].map(({ inner: p }) => ({ text: [...elements(p, "t")].map((t) => unescapeXml(t.inner)).join(""), level: Number(first(p, "pPr")?.attributes.lvl ?? 0) })).filter(({ text }) => text.trim());
      if (/<(?:\w+:)?ph\b[^>]*type="(ctrT|t)itle"/.test(inner) && !slide.title) slide.title = lines.map(({ text }) => text).join(" ");
      else slide.lines.push(...lines);
    }
    // As células de uma tabela não estão em um "sp".
    for (const { inner } of elements(xml, "tr")) slide.lines.push({ text: [...elements(inner, "tc")].map((c) => [...elements(c.inner, "t")].map((t) => unescapeXml(t.inner)).join("")).join(" | "), level: 0 });
    const media = parts.links(name);
    for (const { attributes: a } of elements(xml, "blip")) {
      const file = media.get(a["r:embed"] ?? "") ?? "";
      const [type, image] = [IMAGES[file.split(".").at(-1)!.toLowerCase()], parts.data(file)];
      if (type && image) slide.images.push({ type, data: image });
    }
    return slide;
  });
}

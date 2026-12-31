/** Como os terminais de uma aba dividem o espaço. Cada divisão tem dois lados, e um lado pode ser outra divisão. */
export type Layout = string | Split;
export interface Split {
  /** "row": lado a lado. "column": um embaixo do outro. */
  way: "row" | "column";
  /** Quanto fica com o primeiro, de 0 a 1. */
  share: number;
  first: Layout;
  second: Layout;
}
export type Way = Split["way"];
export type Direction = "left" | "right" | "up" | "down";

/** Em partes do espaço todo, de 0 a 1. */
export interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** A borda que se arrasta. `path` diz qual divisão é, a partir da de fora. */
export interface Edge {
  path: string;
  way: Way;
  share: number;
  /** O espaço que ela divide. */
  box: Box;
}

export const WHOLE: Box = { left: 0, top: 0, width: 1, height: 1 };
const MIN_SHARE = 0.1;

export const idsIn = (layout: Layout): string[] => (typeof layout === "string" ? [layout] : [...idsIn(layout.first), ...idsIn(layout.second)]);

/** Troca um terminal por outra coisa, no mesmo lugar. */
export function replace(layout: Layout, id: string, by: Layout): Layout {
  if (typeof layout === "string") return layout === id ? by : layout;
  return { ...layout, first: replace(layout.first, id, by), second: replace(layout.second, id, by) };
}

/** Tira um terminal, e o vizinho fica com o espaço dele. */
export function without(layout: Layout, id: string): Layout | undefined {
  if (typeof layout === "string") return layout === id ? undefined : layout;
  const first = without(layout.first, id);
  const second = without(layout.second, id);
  return first === undefined ? second : second === undefined ? first : { ...layout, first, second };
}

/** Muda o tamanho dos lados de uma divisão. */
export function withShare(layout: Layout, path: string, share: number): Layout {
  if (typeof layout === "string") return layout;
  if (!path) return { ...layout, share: Math.min(1 - MIN_SHARE, Math.max(MIN_SHARE, share)) };
  const side = path[0] === "1" ? "first" : "second";
  return { ...layout, [side]: withShare(layout[side], path.slice(1), share) };
}

/** O mesmo espaço para todos os que estão na mesma direção. */
export function even(layout: Layout): Layout {
  if (typeof layout === "string") return layout;
  const parts = (side: Layout): number => (typeof side === "string" || side.way !== layout.way ? 1 : parts(side.first) + parts(side.second));
  const [first, second] = [parts(layout.first), parts(layout.second)];
  return { ...layout, share: first / (first + second), first: even(layout.first), second: even(layout.second) };
}

/** Onde fica cada terminal, e cada borda. */
export function arrange(layout: Layout, box: Box = WHOLE, path = ""): { boxes: Map<string, Box>; edges: Edge[] } {
  if (typeof layout === "string") return { boxes: new Map([[layout, box]]), edges: [] };
  const { way, share } = layout;
  const [width, height] = [box.width * share, box.height * share];
  const first = arrange(layout.first, way === "row" ? { ...box, width } : { ...box, height }, `${path}1`);
  const second = arrange(layout.second, way === "row" ? { ...box, left: box.left + width, width: box.width - width } : { ...box, top: box.top + height, height: box.height - height }, `${path}2`);
  return { boxes: new Map([...first.boxes, ...second.boxes]), edges: [{ path, way, share, box }, ...first.edges, ...second.edges] };
}

/** Um embaixo do outro, para uma tela estreita. */
export function stacked(layout: Layout): Map<string, Box> {
  const ids = idsIn(layout);
  return new Map(ids.map((id, i) => [id, { left: 0, top: i / ids.length, width: 1, height: 1 / ids.length }]));
}

/** O terminal mais perto nessa direção, entre os que estão na mesma faixa. */
export function neighbor(layout: Layout, id: string, direction: Direction): string | undefined {
  const { boxes } = arrange(layout);
  const from = boxes.get(id);
  if (!from) return undefined;
  const sideways = direction === "left" || direction === "right";
  const range = ({ left, top, width, height }: Box, along: boolean): [number, number] => (along ? [left, left + width] : [top, top + height]);
  const [start, end] = range(from, sideways);
  const [low, high] = range(from, !sideways);
  const found = [...boxes].flatMap(([other, box]) => {
    const [otherStart, otherEnd] = range(box, sideways);
    const [otherLow, otherHigh] = range(box, !sideways);
    const distance = direction === "left" || direction === "up" ? start - otherEnd : otherStart - end;
    const shared = Math.min(high, otherHigh) - Math.max(low, otherLow);
    // As contas com frações deixam sobras minúsculas.
    return other !== id && distance > -1e-6 && shared > 1e-6 ? [{ other, distance, shared }] : [];
  });
  return found.sort((a, b) => (Math.abs(a.distance - b.distance) > 1e-6 ? a.distance - b.distance : b.shared - a.shared))[0]?.other;
}

/** O que estava guardado, só com os terminais que ainda existem. Os que faltarem entram ao lado. */
export function layoutFrom(saved: unknown, ids: string[]): Layout | undefined {
  const left = new Set(ids);
  const read = (value: unknown): Layout | undefined => {
    if (typeof value === "string") return left.delete(value) ? value : undefined;
    if (typeof value !== "object" || value === null) return undefined;
    const { way, share, first: a, second: b } = value as Record<string, unknown>;
    const [first, second] = [read(a), read(b)];
    if (first === undefined || second === undefined) return first ?? second;
    const valid = typeof share === "number" && share >= MIN_SHARE && share <= 1 - MIN_SHARE;
    return { way: way === "column" ? "column" : "row", share: valid ? share : 0.5, first, second };
  };
  const layout = read(saved);
  const missing = [...left];
  return missing.reduce<Layout | undefined>((all, id) => (all === undefined ? id : { way: "row", share: 0.5, first: all, second: id }), layout);
}

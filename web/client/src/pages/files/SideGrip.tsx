import { useEffect, useRef, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import { useSaved } from "@/lib/saved.ts";

const USUAL = 280;
const MIN = 190;
/** O que sempre sobra para o código. */
const LEFT = 420;
const isWidth = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);

/** A borda que muda a largura da lateral. */
export function SideGrip(): ReactNode {
  const [saved, setSaved] = useSaved("pmx-ide-side", USUAL, isWidth);
  const width = useRef(saved);
  const grip = useRef<HTMLDivElement>(null);
  const apply = (next: number) => {
    const side = grip.current!.parentElement!;
    width.current = Math.round(Math.max(MIN, Math.min(side.parentElement!.clientWidth - LEFT, next)));
    side.style.width = `${width.current}px`;
  };
  useEffect(() => {
    apply(width.current);
    const onResize = () => apply(width.current);
    addEventListener("resize", onResize);
    return () => removeEventListener("resize", onResize);
  }, []);
  const onPointerMove = (event: PointerEvent) => { if (event.currentTarget.hasPointerCapture(event.pointerId)) apply(event.clientX - grip.current!.parentElement!.getBoundingClientRect().left); };
  const onKeyDown = (event: KeyboardEvent) => {
    const step = event.key === "ArrowRight" ? 24 : event.key === "ArrowLeft" ? -24 : 0;
    if (!step) return;
    event.preventDefault();
    apply(width.current + step);
    setSaved(width.current);
  };
  return <div ref={grip} className="ide-grip" role="separator" aria-orientation="vertical" aria-label="Largura da lateral" aria-valuenow={saved} aria-valuemin={MIN} tabIndex={0} onKeyDown={onKeyDown} onDoubleClick={() => { apply(USUAL); setSaved(USUAL); }}
    onPointerDown={(e) => e.currentTarget.setPointerCapture(e.pointerId)} onPointerMove={onPointerMove} onPointerUp={() => setSaved(width.current)} />;
}

import { useEffect, useRef, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import { useSaved } from "@/lib/saved.ts";
import type { TerminalCenter } from "./TerminalCenter.ts";
import { TerminalPage } from "./TerminalPage.tsx";

const USUAL = 300;
const MIN = 150;
/** O que sempre sobra para a tela de cima. */
const LEFT = 220;
const within = (height: number): number => Math.round(Math.max(MIN, Math.min(innerHeight - LEFT, height)));
const isHeight = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);

/** Os mesmos terminais, embaixo de qualquer tela. A altura vai para o CSS, porque outras telas se ajustam a ela. */
export function TerminalDock({ center, onClose }: { center: TerminalCenter; onClose: () => void }): ReactNode {
  const [saved, setSaved] = useSaved("pmx-dock-height", USUAL, isHeight);
  const height = useRef(saved);
  const apply = (next: number) => {
    height.current = within(next);
    document.documentElement.style.setProperty("--dock", `${height.current}px`);
  };
  useEffect(() => {
    apply(height.current);
    const onResize = () => apply(height.current);
    addEventListener("resize", onResize);
    return () => {
      removeEventListener("resize", onResize);
      document.documentElement.style.removeProperty("--dock");
    };
  }, []);
  const onPointerMove = (event: PointerEvent) => { if (event.currentTarget.hasPointerCapture(event.pointerId)) apply(innerHeight - event.clientY); };
  const onKeyDown = (event: KeyboardEvent) => {
    const step = event.key === "ArrowUp" ? 24 : event.key === "ArrowDown" ? -24 : 0;
    if (!step) return;
    event.preventDefault();
    apply(height.current + step);
    setSaved(height.current);
  };
  return (
    <section className="term-dock" aria-label="Terminal">
      <div className="term-grip" role="separator" aria-orientation="horizontal" aria-label="Altura do terminal" aria-valuenow={saved} aria-valuemin={MIN} tabIndex={0} onKeyDown={onKeyDown} onDoubleClick={() => { apply(USUAL); setSaved(USUAL); }}
        onPointerDown={(e) => e.currentTarget.setPointerCapture(e.pointerId)} onPointerMove={onPointerMove} onPointerUp={() => setSaved(height.current)} />
      <TerminalPage center={center} onHide={onClose} />
    </section>
  );
}

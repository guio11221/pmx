import type { ReactNode } from "react";

const STEPS = [0.5, 0.67, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 2, 3];

/** O tamanho em que o documento aparece. */
export function Zoom({ value, onChange }: { value: number; onChange: (value: number) => void }): ReactNode {
  const smaller = STEPS.findLast((step) => step < value - 0.005);
  const bigger = STEPS.find((step) => step > value + 0.005);
  return (
    <div className="zoom" role="group" aria-label="Zoom">
      <button type="button" className="icon-button" aria-label="Diminuir" title="Diminuir" disabled={!smaller} onClick={() => onChange(smaller!)}>−</button>
      <button type="button" className="link-button" title="Voltar a 100%" onClick={() => onChange(1)}>{Math.round(value * 100)}%</button>
      <button type="button" className="icon-button" aria-label="Aumentar" title="Aumentar" disabled={!bigger} onClick={() => onChange(bigger!)}>+</button>
    </div>
  );
}

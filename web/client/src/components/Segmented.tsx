import type { ReactNode } from "react";

interface Props<T extends string> {
  label: string;
  options: Record<T, string>;
  value: T;
  onChange: (value: T) => void;
}

/** Poucas opções, todas à vista, com uma escolhida. */
export function Segmented<T extends string>({ label, options, value, onChange }: Props<T>): ReactNode {
  return (
    <div className="segmented" role="group" aria-label={label}>
      {(Object.keys(options) as T[]).map((id) => <button key={id} type="button" aria-pressed={value === id} onClick={() => onChange(id)}>{options[id]}</button>)}
    </div>
  );
}

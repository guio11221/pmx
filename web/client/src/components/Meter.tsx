import type { ReactNode } from "react";

const HIGH = 0.9;

/** Quanto de um recurso está em uso. */
export function Meter({ label, value, share }: { label: string; value: string; share: number }): ReactNode {
  const percent = Math.round(Math.min(1, Math.max(0, share)) * 100);
  return (
    <div className="meter">
      <span className="muted">{label}</span>
      <span>{value}</span>
      <div className="meter-track" role="meter" aria-label={label} aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100}>
        <i data-high={share >= HIGH || undefined} style={{ width: `${percent}%` }} />
      </div>
    </div>
  );
}

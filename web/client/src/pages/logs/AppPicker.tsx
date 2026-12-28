import type { ReactNode } from "react";
import { MAX_LOGS, type LogTarget, type MachineInfo } from "@web/api.ts";
import { statusOf } from "@/lib/appStatus.ts";
import { splitKey } from "@/lib/format.ts";
import { toneOf } from "./appLabels.ts";
import { placedApps, targetId, targetOf, type PlacedApp } from "@/lib/target.ts";

/** Os projetos e os apps deles. O nome do projeto mostra só ele; as caixas somam ou tiram um app. */
export function AppPicker({ machines, targets, onChange }: { machines: MachineInfo[]; targets: LogTarget[]; onChange: (targets: LogTarget[]) => void }): ReactNode {
  const chosen = new Set(targets.map(targetId));
  const all = placedApps(machines);
  const projects = [...Map.groupBy(all, ({ app }) => splitKey(app.key).project)];
  const isOn = (placed: PlacedApp) => chosen.has(targetId(targetOf(placed)));
  const toggle = (target: LogTarget, on: boolean) => onChange(on ? [...targets, target] : targets.filter((t) => targetId(t) !== targetId(target)));
  if (!projects.length) return null;
  return (
    <nav className="picker panel flush" aria-label="Projetos no log">
      {all.length > 1 && <button type="button" className="picker-project" aria-pressed={all.every(isOn)} onClick={() => onChange(all.slice(0, MAX_LOGS).map(targetOf))}>Todos juntos</button>}
      {projects.map(([project, apps]) => {
        const only = apps.every(isOn) && apps.length === targets.length;
        return (
          <section key={project}>
            <button type="button" className="picker-project" aria-pressed={only} title={`Ver só ${project}`} onClick={() => onChange(apps.slice(0, MAX_LOGS).map(targetOf))}>{project}</button>
            {apps.map((placed) => {
              const target = targetOf(placed);
              const on = isOn(placed);
              const { kind, label } = statusOf(placed.app);
              return (
                <label key={targetId(target)} data-app={toneOf(machines, target)} title={`${target.key} em ${placed.machine.name}: ${label}`}>
                  <input type="checkbox" checked={on} disabled={!on && targets.length >= MAX_LOGS} onChange={(e) => toggle(target, e.target.checked)} />
                  <span>{splitKey(target.key).name}{machines.length > 1 && <small> {placed.machine.name}</small>}</span>
                  <span className="status" data-kind={kind}><i aria-hidden="true" /></span>
                </label>
              );
            })}
          </section>
        );
      })}
    </nav>
  );
}

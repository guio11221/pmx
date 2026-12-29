import type { ReactNode } from "react";
import type { LinkAction } from "@pmx/link.ts";
import { canDo } from "@/lib/access.ts";
import { isActive } from "@/lib/appStatus.ts";
import { targetId, targetOf, type PlacedApp } from "@/lib/target.ts";
import { usePanel } from "@/live/PanelContext.ts";
import { Icon } from "./Icon.tsx";

const LABELS: Record<LinkAction, string> = { start: "Iniciar", restart: "Reiniciar", stop: "Parar" };

/** Iniciar, parar e reiniciar um app. `compact` mostra só os ícones, para caber em uma linha. */
export function AppActions({ machine, app, compact }: PlacedApp & { compact?: boolean }): ReactNode {
  const { busy, act } = usePanel();
  if (!canDo(machine, "operate", app.key)) return null;
  const disabled = app.off || busy.has(targetId(targetOf({ machine, app })));
  const methods: LinkAction[] = isActive(app) ? ["restart", "stop"] : ["start"];
  return methods.map((method) => (
    <button key={method} type="button" className={compact ? "icon-button" : undefined} disabled={disabled}
      title={app.off ? "O PMX está desligado neste servidor" : compact ? LABELS[method] : undefined} aria-label={compact ? `${LABELS[method]} ${app.key}` : undefined}
      onClick={() => act(machine.id, method, [app.key])}>
      <Icon name={method} />{!compact && LABELS[method]}
    </button>
  ));
}

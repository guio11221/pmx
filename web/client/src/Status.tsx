import type { ReactNode } from "react";
import type { LinkAction, LinkApp } from "../../../src/shared/link.ts";
import { Icon } from "./Icon.tsx";
import { isActive, statusOf } from "./format.ts";

export type Act = (machineId: string, method: LinkAction, keys: string[]) => void;

export function Status({ app, busy }: { app: LinkApp; busy?: string }): ReactNode {
  const { kind, label } = statusOf(app);
  return <span className="status" data-kind={busy ? "wait" : kind}><i aria-hidden="true" />{busy ?? label}</span>;
}

/** Iniciar, parar e reiniciar um app. */
export function AppActions({ machineId, app, busy, onAct }: { machineId: string; app: LinkApp; busy?: string; onAct: Act }): ReactNode {
  const act = (method: LinkAction) => () => onAct(machineId, method, [app.key]);
  const disabled = Boolean(busy);
  return isActive(app) ? (
    <>
      <button type="button" disabled={disabled} onClick={act("restart")}><Icon name="restart" />Reiniciar</button>
      <button type="button" disabled={disabled} onClick={act("stop")}><Icon name="stop" />Parar</button>
    </>
  ) : <button type="button" disabled={disabled} onClick={act("start")}><Icon name="start" />Iniciar</button>;
}

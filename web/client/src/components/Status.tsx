import type { ReactNode } from "react";
import type { PanelApp } from "@web/api.ts";
import { statusOf, type Kind } from "@/lib/appStatus.ts";

/** A cor e a forma do ponto dizem o mesmo que o texto. */
export function StatusLabel({ kind, children }: { kind: Kind; children: ReactNode }): ReactNode {
  return <span className="status" data-kind={kind}><i aria-hidden="true" />{children}</span>;
}

export function Status({ app, busy }: { app: PanelApp; busy?: string }): ReactNode {
  const { kind, label } = statusOf(app);
  return <StatusLabel kind={busy ? "wait" : kind}>{busy ?? label}</StatusLabel>;
}

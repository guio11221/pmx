import type { ReactNode } from "react";
import type { MachineInfo } from "@web/api.ts";
import { ago } from "@/lib/format.ts";

/** Por que os apps estão desligados e como voltar. O painel não consegue abrir o PMX: é ele que procura o painel. */
export function offText({ online, lastSeenAt }: MachineInfo): ReactNode {
  return <>{online ? "O PMX está desligado neste servidor." : `Sem contato com o PMX${lastSeenAt ? ` ${ago(lastSeenAt)}` : ""}.`} Para abri-lo, rode <code>pmx list</code> no servidor.</>;
}

export function OffNotice({ machines }: { machines: MachineInfo[] }): ReactNode {
  return machines.filter((m) => m.apps.some((app) => app.off)).map((m) => <p key={m.id} className="off-notice" role="status"><b>{m.name}:</b> {offText(m)}</p>);
}

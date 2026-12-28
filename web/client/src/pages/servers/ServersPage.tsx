import type { ReactNode } from "react";
import { PageHead } from "@/components/PageHead.tsx";
import { plural } from "@/lib/format.ts";
import { placedApps } from "@/lib/target.ts";
import { usePanel } from "@/live/PanelContext.ts";
import { ServerPanel } from "./ServerPanel.tsx";

/** Com poucos apps, já aparecem abertos. */
const OPEN_BY_DEFAULT = 3;

/** Cada servidor e os apps dele. */
export function ServersPage(): ReactNode {
  const { machines } = usePanel();
  const total = placedApps(machines).length;
  return (
    <>
      <PageHead title="Servidores" note={`${machines.filter((m) => m.online).length} de ${plural(machines.length, "servidor conectado", "servidores conectados")}`} />
      {machines.map((m) => <ServerPanel key={m.id} machine={m} openApps={total <= OPEN_BY_DEFAULT} />)}
    </>
  );
}

import type { ReactNode } from "react";
import { Icon } from "@/components/Icon.tsx";
import { PageHead } from "@/components/PageHead.tsx";
import { count, plural } from "@/lib/format.ts";
import { usePanel } from "@/live/PanelContext.ts";
import { ServerBlock } from "./ServerBlock.tsx";

/** Os computadores: a conexão, o consumo e o que roda em cada um. */
export function ServersPage(): ReactNode {
  const { machines, openConnect, user } = usePanel();
  return (
    <>
      <PageHead title="Servidores" note={`${count(machines.filter((m) => m.online).length)} de ${plural(machines.length, "servidor conectado", "servidores conectados")}`}>
        {user.owner && <button type="button" className="primary" onClick={openConnect}><Icon name="plus" />Conectar servidor</button>}
      </PageHead>
      <div className="blocks">{machines.map((machine) => <ServerBlock key={machine.id} machine={machine} />)}</div>
    </>
  );
}

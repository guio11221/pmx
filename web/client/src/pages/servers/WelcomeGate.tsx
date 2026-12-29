import { useState, type ReactNode } from "react";
import { usePanel } from "@/live/PanelContext.ts";
import { ConnectSteps } from "./ConnectSteps.tsx";

/** Sem nenhum servidor, mostra como conectar o primeiro no lugar da tela. */
export function WelcomeGate({ children }: { children: ReactNode }): ReactNode {
  const { machines, user } = usePanel();
  // Continua aqui até a primeira máquina chegar, para o comando com o token não sumir da tela.
  const [welcome, setWelcome] = useState(machines.length === 0);
  if (!welcome && !machines.length) setWelcome(true); // O último foi removido.
  if (!welcome || machines.some((m) => m.online) || (!user.owner && machines.length)) return children;
  if (!user.owner) return <section className="panel welcome"><h1>Nenhum servidor liberado para você</h1><p className="muted">Quem convidou você precisa escolher o que você pode ver. Assim que isso acontecer, aparece aqui.</p></section>;
  return (
    <section className="panel welcome">
      <h1>Conecte seu primeiro servidor</h1>
      <p className="muted">O painel gera um token, você roda um comando na máquina, e os apps dela aparecem aqui.</p>
      <ConnectSteps onDone={() => setWelcome(false)} />
    </section>
  );
}

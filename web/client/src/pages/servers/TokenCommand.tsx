import { useState, type ReactNode } from "react";
import type { NewToken } from "@web/api.ts";
import { StatusLabel } from "@/components/Status.tsx";
import { usePanel } from "@/live/PanelContext.ts";

/** O comando para rodar na máquina, e o aviso de quando ela chegar. */
export function TokenCommand({ created, onDone }: { created: NewToken; onDone: () => void }): ReactNode {
  const [copied, setCopied] = useState(false);
  const machine = usePanel().machines.find((m) => m.id === created.id);
  const copy = () => navigator.clipboard.writeText(created.command).then(() => setCopied(true), () => setCopied(false));
  const online = machine?.online ?? false;
  return (
    <div className="token">
      <p>Na máquina, com o PMX instalado, rode:</p>
      <pre className="command">{created.command}</pre>
      <p className="muted">O token aparece só agora e dá controle sobre os apps dessa máquina, então não o compartilhe.</p>
      <p role="status"><StatusLabel kind={online ? "ok" : "wait"}>{online ? `${machine!.name} está conectado` : "Esperando o servidor se conectar…"}</StatusLabel></p>
      <div className="buttons">
        <button type="button" className={online ? "" : "primary"} onClick={copy}>{copied ? "Copiado" : "Copiar comando"}</button>
        {online && <button type="button" className="primary" onClick={onDone}>Ver os apps</button>}
      </div>
    </div>
  );
}

import { useState, type ReactNode } from "react";
import type { MachineInfo, NewToken } from "../../shared/api.ts";
import { api } from "./api.ts";
import { Dialog } from "./Dialog.tsx";
import { Field, Form } from "./Form.tsx";

/** Dá um nome ao servidor, mostra o comando com o token e espera ele chegar. */
export function ConnectSteps({ machines, onDone }: { machines: MachineInfo[]; onDone: () => void }): ReactNode {
  const [created, setCreated] = useState<NewToken>();
  if (created) return <Token created={created} machine={machines.find((m) => m.id === created.id)} onDone={onDone} />;
  return (
    <Form submit="Gerar token" onSubmit={async (fields) => setCreated(await api("POST", "/api/machines", fields))}>
      <Field label="Nome do servidor" name="name" maxLength={100} hint="Por exemplo: Notebook, Servidor da loja." autoComplete="off" autoFocus />
    </Form>
  );
}

function Token({ created, machine, onDone }: { created: NewToken; machine?: MachineInfo; onDone: () => void }): ReactNode {
  const [copied, setCopied] = useState(false);
  const copy = () => navigator.clipboard.writeText(created.command).then(() => setCopied(true), () => setCopied(false));
  const online = machine?.online ?? false;
  return (
    <div className="token">
      <p>Na máquina, com o PMX instalado, rode:</p>
      <pre className="command">{created.command}</pre>
      <p className="muted">O token aparece só agora e dá controle sobre os apps dessa máquina, então não o compartilhe.</p>
      <p className="status" role="status" data-kind={online ? "ok" : "wait"}><i aria-hidden="true" />{online ? `${machine!.name} está conectado` : "Esperando o servidor se conectar…"}</p>
      <div className="buttons">
        <button type="button" className={online ? "" : "primary"} onClick={copy}>{copied ? "Copiado" : "Copiar comando"}</button>
        {online && <button type="button" className="primary" onClick={onDone}>Ver os apps</button>}
      </div>
    </div>
  );
}

export function RenewToken({ machine, onClose }: { machine: MachineInfo; onClose: () => void }): ReactNode {
  const [created, setCreated] = useState<NewToken>();
  return (
    <Dialog title={`Token de ${machine.name}`} onClose={onClose}>
      {created ? <Token created={created} machine={machine} onDone={onClose} /> : (
        <>
          <p>Gere outro token se perdeu o comando ou acha que alguém o viu. O atual para de valer na hora, e o servidor fica desconectado até você rodar o comando novo nele.</p>
          <Form submit="Gerar outro token" onSubmit={async () => setCreated(await api("POST", `/api/machines/${machine.id}/token`))}>{null}</Form>
        </>
      )}
    </Dialog>
  );
}

export function RemoveMachine({ machine, onClose }: { machine: MachineInfo; onClose: () => void }): ReactNode {
  return (
    <Dialog title={`Remover ${machine.name}`} onClose={onClose}>
      <p>Tira o servidor do painel e apaga o histórico, os problemas e os eventos dele. Os apps continuam rodando na máquina.</p>
      <Form submit="Remover e apagar" danger onSubmit={async () => {
        await api("DELETE", `/api/machines/${machine.id}`);
        onClose();
      }}>{null}</Form>
    </Dialog>
  );
}

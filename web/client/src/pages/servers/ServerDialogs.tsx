import { useState, type ReactNode } from "react";
import type { MachineInfo, NewToken } from "@web/api.ts";
import { Dialog } from "@/components/Dialog.tsx";
import { Form } from "@/components/Form.tsx";
import { api } from "@/lib/api.ts";
import { TokenCommand } from "./TokenCommand.tsx";

interface Props {
  machine: MachineInfo;
  onClose: () => void;
}

export function RenewToken({ machine, onClose }: Props): ReactNode {
  const [created, setCreated] = useState<NewToken>();
  return (
    <Dialog title={`Token de ${machine.name}`} onClose={onClose}>
      {created ? <TokenCommand created={created} onDone={onClose} /> : (
        <>
          <p>Gere outro token se perdeu o comando ou acha que alguém o viu. O atual para de valer na hora, e o servidor fica desconectado até você rodar o comando novo nele.</p>
          <Form submit="Gerar outro token" onSubmit={async () => setCreated(await api("POST", `/api/machines/${machine.id}/token`))}>{null}</Form>
        </>
      )}
    </Dialog>
  );
}

export function RemoveMachine({ machine, onClose }: Props): ReactNode {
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

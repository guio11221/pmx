import { useState, type ReactNode } from "react";
import type { NewToken } from "@web/api.ts";
import { Field, Form } from "@/components/Form.tsx";
import { api } from "@/lib/api.ts";
import { TokenCommand } from "./TokenCommand.tsx";

/** Dá um nome ao servidor, mostra o comando com o token e espera ele chegar. */
export function ConnectSteps({ onDone }: { onDone: () => void }): ReactNode {
  const [created, setCreated] = useState<NewToken>();
  if (created) return <TokenCommand created={created} onDone={onDone} />;
  return (
    <Form submit="Gerar token" onSubmit={async (fields) => setCreated(await api("POST", "/api/machines", fields))}>
      <Field label="Nome do servidor" name="name" maxLength={100} hint="Por exemplo: Notebook, Servidor da loja." autoComplete="off" autoFocus />
    </Form>
  );
}

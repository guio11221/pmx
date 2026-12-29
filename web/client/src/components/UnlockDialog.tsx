import type { ReactNode } from "react";
import { api } from "@/lib/api.ts";
import { isUnsafe } from "@/lib/browser.ts";
import { usePanel } from "@/live/PanelContext.ts";
import { Dialog } from "./Dialog.tsx";
import { CodeField, Field, Form } from "./Form.tsx";

/** Quem achou o navegador aberto não chega aos arquivos do servidor: a senha é pedida de novo. */
export function UnlockDialog({ onDone }: { onDone: (unlocked: boolean) => void }): ReactNode {
  const { user } = usePanel();
  return (
    <Dialog title="Confirme que é você" onClose={() => onDone(false)}>
      <p className="question">Os arquivos do servidor podem ter senhas e mudam como os apps funcionam. Depois de 30 minutos sem uso, a senha é pedida de novo.</p>
      {isUnsafe && <p className="problem">Este painel está sem https: a senha e os arquivos passam abertos pela rede.</p>}
      <Form submit="Continuar" onSubmit={async (fields) => { await api("POST", "/api/terminal/unlock", fields); onDone(true); }}>
        <Field label="Sua senha" name="password" type="password" autoComplete="current-password" autoFocus />
        {user.twoFactor && <CodeField waits />}
      </Form>
    </Dialog>
  );
}

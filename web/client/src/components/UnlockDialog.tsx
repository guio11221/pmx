import type { ReactNode } from "react";
import { api } from "@/lib/api.ts";
import { isUnsafe } from "@/lib/browser.ts";
import { usePanel } from "@/live/PanelContext.ts";
import { Dialog } from "./Dialog.tsx";
import { CodeField, Field, Form } from "./Form.tsx";

interface Props {
  /** Por que a senha é pedida. */
  text?: string;
  /** A senha passaria aberta pela rede. */
  unsafe?: boolean;
  /** Manda a senha ao painel. Falha com o motivo. */
  unlock?: (fields: { password: string; code?: string }) => Promise<unknown>;
  onDone: (unlocked: boolean) => void;
}

/** Quem achou o navegador aberto não chega ao servidor: a senha é pedida de novo. */
export function UnlockDialog({ text = "Isto mexe direto no servidor, com o mesmo poder do terminal.", unsafe = isUnsafe, unlock = (fields) => api("POST", "/api/terminal/unlock", fields), onDone }: Props): ReactNode {
  const { user } = usePanel();
  return (
    <Dialog title="Confirme que é você" onClose={() => onDone(false)}>
      <p className="question">{text} Depois de 30 minutos sem uso, a senha é pedida de novo.</p>
      {unsafe && <p className="problem">Este painel está sem https: a senha e o que você enviar passam abertos pela rede.</p>}
      <Form submit="Continuar" onSubmit={async (fields) => { await unlock(fields as { password: string; code?: string }); onDone(true); }}>
        <Field label="Sua senha" name="password" type="password" autoComplete="current-password" autoFocus />
        {user.twoFactor && <CodeField waits />}
      </Form>
    </Dialog>
  );
}

import { useEffect, useState, type ReactNode } from "react";
import type { InviteOffer, SessionInfo } from "@web/api.ts";
import { Field, Form, PasswordField } from "@/components/Form.tsx";
import { api, signIn } from "@/lib/api.ts";
import { NEW_PASSWORD } from "./password.ts";
import { Entry } from "./SignIn.tsx";

/** Quem abriu o link de um convite cria a própria senha. `user`: o nome de quem já está neste navegador. */
export function InvitePage({ token, user, onDone, onSignOut, onLeave }: { token: string; user?: string; onDone: (session: SessionInfo) => void; onSignOut: () => void; onLeave: () => void }): ReactNode {
  const [offer, setOffer] = useState<InviteOffer>();
  const [problem, setProblem] = useState("");
  useEffect(() => {
    setOffer(undefined);
    setProblem("");
    api<InviteOffer>("POST", "/api/invite", { token }).then(setOffer, (e: Error) => setProblem(e.message));
  }, [token]);
  if (problem) return <Entry><header><h1>Convite</h1></header><p className="problem" role="alert">{problem}</p><p className="entry-links"><button type="button" className="link-button" onClick={onLeave}>{user ? "Voltar ao painel" : "Já tenho conta"}</button></p></Entry>;
  if (!offer) return <Entry>{null}</Entry>;
  if (user) {
    return (
      <Entry>
        <header><h1>Este navegador já está em uma conta</h1><p className="muted">O convite é para {offer.email}, e aqui está aberta a conta de {user}. Para testar o convite sem sair, abra o link em uma janela anônima.</p></header>
        <div className="buttons"><button type="button" className="primary" onClick={onLeave}>Voltar ao painel</button><button type="button" onClick={onSignOut}>Sair e aceitar</button></div>
      </Entry>
    );
  }
  return (
    <Entry>
      <header><h1>{offer.by} convidou você</h1><p className="muted">Crie sua senha para entrar no painel com {offer.email}.</p></header>
      <Form submit="Criar conta e entrar" onSubmit={async (fields) => onDone(await signIn("/api/invite/accept", { ...fields, token }))}>
        <Field label="Seu nome" name="name" autoComplete="name" maxLength={100} autoFocus />
        <PasswordField label="Senha" name="password" {...NEW_PASSWORD} known={[offer.email]} />
      </Form>
    </Entry>
  );
}

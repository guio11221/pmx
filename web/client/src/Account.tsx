import { useState, type ReactNode } from "react";
import type { UserInfo } from "../../shared/api.ts";
import { api } from "./api.ts";
import { Field, Form } from "./Form.tsx";
import { PASSWORD_HINT } from "./SignIn.tsx";

export function Account({ user, onSignOut }: { user: UserInfo; onSignOut: () => void }): ReactNode {
  const [changed, setChanged] = useState(0);
  return (
    <>
      <header className="page-head"><h1>Sua conta</h1></header>
      <div className="two">
        <section className="panel">
          <h2>{user.name}</h2>
          <p>{user.email}</p>
          <div className="buttons"><button type="button" onClick={onSignOut}>Sair</button></div>
        </section>
        <section className="panel">
          <h2>Trocar a senha</h2>
          {/* A chave nova esvazia os campos depois da troca. */}
          <Form key={changed} submit="Trocar senha" onSubmit={async (fields) => {
            await api("POST", "/api/password", fields);
            setChanged((n) => n + 1);
          }}>
            <Field label="Senha atual" name="current" type="password" autoComplete="current-password" />
            <Field label="Senha nova" name="next" type="password" autoComplete="new-password" minLength={10} maxLength={200} hint={PASSWORD_HINT} />
          </Form>
          {changed > 0 && <p role="status">Senha trocada. Os outros navegadores saíram da conta.</p>}
        </section>
      </div>
    </>
  );
}

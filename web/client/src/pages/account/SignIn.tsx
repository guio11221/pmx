import type { ReactNode } from "react";
import type { SessionInfo } from "@web/api.ts";
import { Field, Form } from "@/components/Form.tsx";
import { Logo } from "@/components/Logo.tsx";
import { api } from "@/lib/api.ts";
import { NEW_PASSWORD } from "./password.ts";

/** Entrar ou, em um painel novo, criar a primeira conta. */
export function SignIn({ setup, onDone }: { setup: boolean; onDone: (session: SessionInfo) => void }): ReactNode {
  return (
    <main className="sign-in">
      <Logo />
      <section className="panel">
        {setup ? (
          <>
            <h1>Crie sua conta</h1>
            <p className="muted">É a primeira deste painel. Depois dela, só entra quem tiver a senha.</p>
            <Form key="setup" submit="Criar conta" onSubmit={async (fields) => onDone(await api("POST", "/api/setup", fields))}>
              <Field label="Nome" name="name" autoComplete="name" maxLength={100} autoFocus />
              <Field label="Email" name="email" type="email" autoComplete="username" />
              <Field label="Senha" name="password" {...NEW_PASSWORD} />
            </Form>
          </>
        ) : (
          <>
            <h1>Entrar no painel</h1>
            <Form key="login" submit="Entrar" onSubmit={async (fields) => onDone(await api("POST", "/api/login", fields))}>
              <Field label="Email" name="email" type="email" autoComplete="username" autoFocus />
              <Field label="Senha" name="password" type="password" autoComplete="current-password" />
            </Form>
          </>
        )}
      </section>
    </main>
  );
}

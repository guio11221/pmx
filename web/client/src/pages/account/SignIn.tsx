import type { ReactNode } from "react";
import type { SessionInfo } from "@web/api.ts";
import { Field, Form } from "@/components/Form.tsx";
import { Icon, type IconName } from "@/components/Icon.tsx";
import { Logo } from "@/components/Logo.tsx";
import { api } from "@/lib/api.ts";
import { NEW_PASSWORD } from "./password.ts";

const FEATURES: Array<{ icon: IconName; title: string; text: string }> = [
  { icon: "servers", title: "Processos", text: "Inicie, pare e reinicie os apps de cada servidor." },
  { icon: "overview", title: "Desempenho", text: "Disponibilidade, consumo e erros, hora a hora." },
  { icon: "sync", title: "Atualizações", text: "Sincronize os projetos com o GitHub." },
];

/** Entrar ou, em um painel novo, criar a primeira conta. */
export function SignIn({ setup, onDone }: { setup: boolean; onDone: (session: SessionInfo) => void }): ReactNode {
  return (
    <div className="entry">
      <aside className="entry-brand">
        <Logo />
        <p className="entry-title">Gestão dos seus servidores e apps</p>
        <ul>{FEATURES.map(({ icon, title, text }) => <li key={title}><span className="tile"><Icon name={icon} /></span><p><b>{title}</b><small>{text}</small></p></li>)}</ul>
      </aside>
      <main className="entry-form">
        {setup ? (
          <>
            <header><h1>Crie sua conta</h1><p className="muted">É a primeira deste painel. Depois dela, só entra quem tiver a senha.</p></header>
            <Form key="setup" submit="Criar conta" onSubmit={async (fields) => onDone(await api("POST", "/api/setup", fields))}>
              <Field label="Nome" name="name" autoComplete="name" maxLength={100} autoFocus />
              <Field label="Email" name="email" type="email" autoComplete="username" />
              <Field label="Senha" name="password" {...NEW_PASSWORD} />
            </Form>
          </>
        ) : (
          <>
            <header><h1>Entrar no painel</h1><p className="muted">Use o email e a senha da sua conta.</p></header>
            <Form key="login" submit="Entrar" onSubmit={async (fields) => onDone(await api("POST", "/api/login", fields))}>
              <Field label="Email" name="email" type="email" autoComplete="username" autoFocus />
              <Field label="Senha" name="password" type="password" autoComplete="current-password" />
            </Form>
          </>
        )}
      </main>
    </div>
  );
}

import { useState, type ReactNode } from "react";
import type { SessionInfo } from "@web/api.ts";
import { CodeField, Field, Form, PasswordField } from "@/components/Form.tsx";
import { Logo, LogoArt } from "@/components/Logo.tsx";
import { signIn } from "@/lib/api.ts";
import { NEW_PASSWORD } from "./password.ts";

interface Credentials {
  email: string;
  password: string;
  remember: boolean;
}

/** Entrar ou, em um painel novo, criar a primeira conta. */
export function SignIn({ setup, onDone }: { setup: boolean; onDone: (session: SessionInfo) => void }): ReactNode {
  return <Entry>{setup ? <SetupForm onDone={onDone} /> : <LoginForm onDone={onDone} />}</Entry>;
}

/** A moldura das telas de antes do painel. */
export function Entry({ children }: { children: ReactNode }): ReactNode {
  return (
    <div className="entry">
      <aside className="entry-brand">
        <Logo />
        <LogoArt />
        <p className="entry-title">Seus servidores e apps, sob controle.</p>
      </aside>
      <main className="entry-form">{children}</main>
    </div>
  );
}

function SetupForm({ onDone }: { onDone: (session: SessionInfo) => void }): ReactNode {
  return (
    <>
      <header><h1>Crie sua conta</h1><p className="muted">É a primeira deste painel. Depois dela, só entra quem tiver a senha.</p></header>
      <Form submit="Criar conta" onSubmit={async (fields) => onDone(await signIn("/api/setup", fields))}>
        <Field label="Nome" name="name" autoComplete="name" maxLength={100} autoFocus />
        <Field label="Email" name="email" type="email" autoComplete="username" />
        <PasswordField label="Senha" name="password" {...NEW_PASSWORD} known={[]} />
      </Form>
    </>
  );
}

function LoginForm({ onDone }: { onDone: (session: SessionInfo) => void }): ReactNode {
  // A senha já conferida, enquanto falta o código. Fica só na memória da página.
  const [waiting, setWaiting] = useState<Credentials>();
  const [recovery, setRecovery] = useState(false);
  if (waiting) {
    return (
      <>
        <header>
          <h1>Confirme que é você</h1>
          <p className="muted">{recovery ? "Digite um dos códigos que você guardou ao ligar as duas etapas. Cada um serve uma vez." : "Abra o aplicativo de autenticação no celular e digite o código do PMX."}</p>
        </header>
        <Form key={String(recovery)} submit="Confirmar" onSubmit={async ({ code }) => onDone(await signIn("/api/login", { ...waiting, code }))}>
          <CodeField recovery={recovery} />
        </Form>
        <p className="entry-links">
          <button type="button" className="link-button" onClick={() => setRecovery(!recovery)}>{recovery ? "Usar o aplicativo" : "Estou sem o celular"}</button>
          <button type="button" className="link-button" onClick={() => { setWaiting(undefined); setRecovery(false); }}>Voltar</button>
        </p>
      </>
    );
  }
  return (
    <>
      <header><h1>Entrar</h1><p className="muted">Use o email e a senha da sua conta.</p></header>
      <Form key="login" submit="Entrar" onSubmit={async ({ email, password, remember }) => {
        const credentials = { email: email!, password: password!, remember: remember !== undefined };
        const session = await signIn("/api/login", credentials);
        if (session.needsCode) setWaiting(credentials);
        else onDone(session);
      }}>
        <Field label="Email" name="email" type="email" autoComplete="username" autoFocus />
        <Field label="Senha" name="password" type="password" autoComplete="current-password" />
        <label className="remember"><input type="checkbox" name="remember" /><span>Manter conectado por 30 dias<small>Deixe desmarcado em um computador que outras pessoas usam.</small></span></label>
      </Form>
    </>
  );
}

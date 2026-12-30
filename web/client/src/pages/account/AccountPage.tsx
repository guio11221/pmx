import { useState, type ReactNode } from "react";
import { Field, Form, PasswordField } from "@/components/Form.tsx";
import { PageHead } from "@/components/PageHead.tsx";
import { Section } from "@/components/Panel.tsx";
import { api } from "@/lib/api.ts";
import { usePanel } from "@/live/PanelContext.ts";
import { AccessPanel } from "./AccessPanel.tsx";
import { NEW_PASSWORD } from "./password.ts";
import { TwoFactorPanel } from "./TwoFactorPanel.tsx";

export function AccountPage(): ReactNode {
  const { user } = usePanel();
  const [changed, setChanged] = useState(0);
  const [version, setVersion] = useState(0);
  const refresh = () => setVersion((n) => n + 1);
  return (
    <>
      <PageHead title="Minha conta" note={`${user.name}, ${user.email}`} />
      <Section title="Senha" note="Trocar a senha tira os outros navegadores da conta.">
        {/* A chave nova esvazia os campos depois da troca. */}
        <Form key={changed} submit="Trocar senha" onSubmit={async (fields) => {
          await api("POST", "/api/password", fields);
          setChanged((n) => n + 1);
          refresh();
        }}>
          <Field label="Senha atual" name="current" type="password" autoComplete="current-password" />
          <PasswordField label="Senha nova" name="next" {...NEW_PASSWORD} known={[user.name, user.email]} />
        </Form>
        {changed > 0 && <p role="status">Senha trocada. Os outros navegadores saíram da conta.</p>}
      </Section>
      <TwoFactorPanel version={version} onChange={refresh} />
      <AccessPanel version={version} />
    </>
  );
}

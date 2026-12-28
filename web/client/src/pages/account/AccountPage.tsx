import { useState, type ReactNode } from "react";
import { Field, Form, PasswordField } from "@/components/Form.tsx";
import { PageHead } from "@/components/PageHead.tsx";
import { Panel } from "@/components/Panel.tsx";
import { Segmented } from "@/components/Segmented.tsx";
import { api } from "@/lib/api.ts";
import { setTheme, THEMES, useTheme } from "@/lib/theme.ts";
import { usePanel } from "@/live/PanelContext.ts";
import { AccessPanel } from "./AccessPanel.tsx";
import { NEW_PASSWORD } from "./password.ts";
import { TwoFactorPanel } from "./TwoFactorPanel.tsx";

export function AccountPage({ onSignOut }: { onSignOut: () => void }): ReactNode {
  const { user } = usePanel();
  const theme = useTheme();
  const [changed, setChanged] = useState(0);
  const [version, setVersion] = useState(0);
  const refresh = () => setVersion((n) => n + 1);
  return (
    <>
      <PageHead icon="user" title="Sua conta" note={`${user.name}, ${user.email}`}><button type="button" onClick={onSignOut}>Sair</button></PageHead>
      <div className="two">
        <Panel title="Trocar a senha">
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
        </Panel>
        <TwoFactorPanel version={version} onChange={refresh} />
      </div>
      <AccessPanel version={version} />
      <Panel title="Aparência">
        <Segmented label="Tema" options={THEMES} value={theme} onChange={setTheme} />
        <p className="muted">Vale só para este navegador.</p>
      </Panel>
    </>
  );
}

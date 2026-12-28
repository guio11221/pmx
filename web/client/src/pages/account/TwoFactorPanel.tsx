import { useState, type ReactNode } from "react";
import type { SessionInfo } from "@web/api.ts";
import { CodeField, Field, Form } from "@/components/Form.tsx";
import { Panel } from "@/components/Panel.tsx";
import { api } from "@/lib/api.ts";
import { download } from "@/lib/download.ts";
import { qrCode } from "@/lib/qr.ts";
import { useApi } from "@/lib/useApi.ts";
import { usePanel } from "@/live/PanelContext.ts";

type Step = { name: "idle" } | { name: "password" } | { name: "scan"; secret: string } | { name: "codes"; codes: string[] } | { name: "remove" };

/** Liga e desliga o código do celular no login. */
export function TwoFactorPanel({ version, onChange }: { version: number; onChange: () => void }): ReactNode {
  const { user } = usePanel();
  const on = useApi<SessionInfo>("/api/session", version).data?.user?.twoFactor ?? user.twoFactor;
  const [step, setStep] = useState<Step>({ name: "idle" });
  const cancel = <button type="button" className="link-button" onClick={() => setStep({ name: "idle" })}>Cancelar</button>;
  return (
    <Panel title="Verificação em duas etapas" tools={<span className="status" data-kind={on ? "good" : "off"}><i aria-hidden="true" />{on ? "Ligada" : "Desligada"}</span>}>
      <div className="two-factor">
        {step.name === "idle" && (
          <>
            <p className="muted">{on ? "Para entrar, além da senha, é preciso o código do aplicativo no seu celular." : "Com ela, quem descobrir sua senha ainda não consegue entrar: falta o código que só o seu celular mostra."}</p>
            <button type="button" className={on ? "danger" : "primary"} onClick={() => setStep(on ? { name: "remove" } : { name: "password" })}>{on ? "Desligar" : "Ligar"}</button>
          </>
        )}
        {step.name === "password" && (
          <>
            <Form submit="Continuar" onSubmit={async (fields) => setStep({ name: "scan", ...(await api<{ secret: string }>("POST", "/api/two-factor/start", fields)) })}>
              <Field label="Sua senha" name="password" type="password" autoComplete="current-password" autoFocus />
            </Form>
            {cancel}
          </>
        )}
        {step.name === "scan" && (
          <>
            <p>Leia o código com o Google Authenticator, o Microsoft Authenticator ou outro aplicativo parecido.</p>
            <QrCode text={`otpauth://totp/PMX:${encodeURIComponent(user.email)}?secret=${step.secret}&issuer=PMX`} />
            <p className="muted">Sem câmera? Digite esta chave no aplicativo: <code className="secret">{step.secret.match(/.{4}/g)!.join(" ")}</code></p>
            <Form submit="Ligar" onSubmit={async (fields) => {
              const { recovery } = await api<{ recovery: string[] }>("POST", "/api/two-factor/confirm", fields);
              onChange();
              setStep({ name: "codes", codes: recovery });
            }}>
              <CodeField />
            </Form>
            {cancel}
          </>
        )}
        {step.name === "codes" && (
          <>
            <p role="status"><b>Está ligada. Guarde estes códigos agora: eles não aparecem de novo.</b> Se você perder o celular, cada um deles entra uma vez. Os outros navegadores saíram da conta.</p>
            <ul className="recovery">{step.codes.map((code) => <li key={code}><code>{code}</code></li>)}</ul>
            <div className="buttons">
              <button type="button" onClick={() => download("pmx-codigos.txt", `${step.codes.join("\n")}\n`)}>Baixar</button>
              <button type="button" className="primary" onClick={() => setStep({ name: "idle" })}>Já guardei</button>
            </div>
          </>
        )}
        {step.name === "remove" && (
          <>
            <Form submit="Desligar" danger onSubmit={async (fields) => {
              await api("POST", "/api/two-factor/remove", fields);
              onChange();
              setStep({ name: "idle" });
            }}>
              <Field label="Sua senha" name="password" type="password" autoComplete="current-password" autoFocus />
              <Field label="Código do aplicativo ou de recuperação" name="code" autoComplete="one-time-code" maxLength={20} />
            </Form>
            {cancel}
          </>
        )}
      </div>
    </Panel>
  );
}

function QrCode({ text }: { text: string }): ReactNode {
  const rows = qrCode(text);
  if (!rows) return null;
  const size = rows.length + 8;
  const path = rows.flatMap((row, y) => row.map((dark, x) => (dark ? `M${x + 4} ${y + 4}h1v1h-1z` : ""))).join("");
  return <svg className="qr" shapeRendering="crispEdges" viewBox={`0 0 ${size} ${size}`} role="img" aria-label="Código QR para o aplicativo"><path fill="#fff" d={`M0 0h${size}v${size}H0z`} /><path fill="#000" d={path} /></svg>;
}

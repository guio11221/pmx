import { useState, type ReactNode } from "react";
import type { AccessInfo } from "@web/api.ts";
import { Section, Waiting } from "@/components/Panel.tsx";
import { api } from "@/lib/api.ts";
import { browserName } from "@/lib/browser.ts";
import { ago } from "@/lib/format.ts";
import { useApi } from "@/lib/useApi.ts";

/** Os navegadores em que a conta está aberta. `version` muda quando algo pode ter encerrado algum. */
export function AccessPanel({ version }: { version: number }): ReactNode {
  const [closed, setClosed] = useState(0);
  const { data, problem } = useApi<AccessInfo[]>("/api/sessions", version + closed);
  const [failure, setFailure] = useState("");
  const close = (path: string) => {
    setFailure("");
    api("DELETE", path).then(() => setClosed((n) => n + 1), (e: Error) => setFailure(e.message));
  };
  const others = data?.filter((a) => !a.current).length ?? 0;
  return (
    <Section title="Onde sua conta está aberta" note="Se não reconhecer algum, saia dele e troque a senha.">
      {failure && <p className="problem" role="alert">{failure}</p>}
      {!data ? <Waiting problem={problem} /> : (
        <ul className="accesses">
          {data.map((access) => (
            <li key={access.id}>
              <span><b>{browserName(access.userAgent)}</b><small>{[access.ip, `entrou ${ago(access.createdAt)}`].filter(Boolean).join(" · ")}</small></span>
              {access.current ? <span className="status" data-kind="good"><i aria-hidden="true" />Este navegador</span> : <><small>usado {ago(access.lastSeenAt)}</small><button type="button" onClick={() => close(`/api/sessions/${access.id}`)}>Sair</button></>}
            </li>
          ))}
        </ul>
      )}
      {others > 0 && <button type="button" className="danger" onClick={() => close("/api/sessions")}>Sair de todos os outros</button>}
    </Section>
  );
}

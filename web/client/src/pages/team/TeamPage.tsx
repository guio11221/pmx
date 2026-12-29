import { useState, type ReactNode } from "react";
import type { Grant } from "@web/access.ts";
import { TERMINAL_LOCKED, type InviteInfo, type InviteLink, type MemberInfo, type TeamInfo } from "@web/api.ts";
import { Dialog } from "@/components/Dialog.tsx";
import { Field, Form } from "@/components/Form.tsx";
import { Icon } from "@/components/Icon.tsx";
import { PageHead } from "@/components/PageHead.tsx";
import { Empty, Panel, Waiting } from "@/components/Panel.tsx";
import { UnlockDialog } from "@/components/UnlockDialog.tsx";
import { describeGrants, LEVEL_LABELS, toChoices, toGrants, type Choices } from "@/lib/access.ts";
import { api } from "@/lib/api.ts";
import { copyText } from "@/lib/copy.ts";
import { ago, dateTime, initials } from "@/lib/format.ts";
import { useApi } from "@/lib/useApi.ts";
import { LOCKED, usePanel } from "@/live/PanelContext.ts";
import { GrantFields } from "./GrantFields.tsx";

/** O que está aberto: um convite novo, ou de novo para o mesmo email, ou o acesso de uma pessoa. */
type Editing = { invite?: InviteInfo } | { member: MemberInfo };

/** Quem mais entra no painel, e o que cada pessoa pode. */
export function TeamPage(): ReactNode {
  const { confirm, notify, fail, user } = usePanel();
  const [version, setVersion] = useState(0);
  const { data, problem } = useApi<TeamInfo>("/api/team", version);
  const [editing, setEditing] = useState<Editing>();
  const [unlock, setUnlock] = useState<(unlocked: boolean) => void>();
  const reload = () => setVersion((n) => n + 1);

  /** Dar acesso pede a senha, se ela não foi confirmada há pouco. */
  const guarded = async <T,>(request: () => Promise<T>): Promise<T> => {
    try {
      return await request();
    } catch (e) {
      if ((e as Error).message !== TERMINAL_LOCKED) throw e;
    }
    const unlocked = await new Promise<boolean>((resolve) => setUnlock(() => resolve));
    setUnlock(undefined);
    if (!unlocked) throw new Error(LOCKED);
    return request();
  };
  const remove = async (path: string, done: string) => {
    await api("DELETE", path).then(() => notify(done), (e: Error) => fail(e.message));
    reload();
  };
  const removeMember = async ({ id, name }: MemberInfo) => {
    if (await confirm({ title: `Remover ${name}?`, text: "A pessoa sai na hora de todos os navegadores e não entra mais. O que ela fez continua no histórico.", button: "Remover" })) await remove(`/api/team/members/${id}`, `${name} saiu da equipe`);
  };

  const invite = <button type="button" className="primary" onClick={() => setEditing({})}><Icon name="plus" />Convidar pessoa</button>;
  return (
    <>
      <PageHead title="Equipe" note="Quem mais entra neste painel, e o que cada pessoa pode">{user.owner && invite}</PageHead>
      {!data ? <Panel><Waiting problem={problem} /></Panel> : (
        <>
          <Panel title="Pessoas" flush>
            {!data.members.length ? <Empty>Só você usa este painel. Convide alguém e escolha os projetos que a pessoa vê.</Empty> : (
              <ul className="team">
                {data.members.map((member) => (
                  <li key={member.id}>
                    <span className="avatar" aria-hidden="true">{initials(member.name)}</span>
                    <div><b>{member.name}</b><small>{member.email}</small><small>{[member.lastSeenAt ? `usou ${ago(member.lastSeenAt)}` : "fora do painel agora", member.twoFactor ? "duas etapas ligadas" : "sem duas etapas"].join(" · ")}</small></div>
                    <Access grants={member.grants} />
                    <div className="buttons">
                      <button type="button" onClick={() => setEditing({ member })}>Mudar acesso</button>
                      <button type="button" className="danger" onClick={() => void removeMember(member)}>Remover</button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
          {data.invites.length > 0 && (
            <Panel title="Convites esperando" flush>
              <ul className="team">
                {data.invites.map((pending) => (
                  <li key={pending.id}>
                    <span className="avatar waiting" aria-hidden="true"><Icon name="user" /></span>
                    <div><b>{pending.email}</b><small>vale até {dateTime(pending.expiresAt)}</small></div>
                    <Access grants={pending.grants} />
                    <div className="buttons">
                      <button type="button" onClick={() => setEditing({ invite: pending })}>Gerar outro link</button>
                      <button type="button" className="danger" onClick={() => void remove(`/api/team/invites/${pending.id}`, "Convite cancelado")}>Cancelar</button>
                    </div>
                  </li>
                ))}
              </ul>
            </Panel>
          )}
        </>
      )}
      {editing && ("member" in editing
        ? <AccessDialog member={editing.member} guarded={guarded} onClose={() => setEditing(undefined)} onDone={() => { setEditing(undefined); notify("Acesso mudado"); reload(); }} />
        : <InviteDialog again={editing.invite} guarded={guarded} onSent={reload} onClose={() => setEditing(undefined)} />)}
      {unlock && <UnlockDialog text="Você está dando acesso aos seus servidores a outra pessoa." onDone={unlock} />}
    </>
  );
}

function Access({ grants }: { grants: Grant[] }): ReactNode {
  const { machines } = usePanel();
  if (!grants.length) return <p className="team-access muted">Sem acesso a nada</p>;
  return <ul className="team-access">{describeGrants(grants, machines).map(({ place, level }) => <li key={place} data-level={level}><b>{place}</b>{LEVEL_LABELS[level]}</li>)}</ul>;
}

type Guarded = <T>(request: () => Promise<T>) => Promise<T>;

function chosenGrants(choices: Choices): Grant[] {
  const grants = toGrants(choices);
  if (!grants.length) throw new Error("Escolha pelo menos um servidor ou projeto.");
  return grants;
}

function AccessDialog({ member, guarded, onClose, onDone }: { member: MemberInfo; guarded: Guarded; onClose: () => void; onDone: () => void }): ReactNode {
  const [choices, setChoices] = useState(() => toChoices(member.grants));
  return (
    <Dialog title={`Acesso de ${member.name}`} onClose={onClose}>
      <Form submit="Salvar acesso" onSubmit={async () => {
        const grants = chosenGrants(choices);
        await guarded(() => api("PUT", `/api/team/members/${member.id}`, { grants }));
        onDone();
      }}>
        <p className="muted">Vale na hora, também nas telas que a pessoa já tem abertas.</p>
        <GrantFields choices={choices} onChange={setChoices} />
      </Form>
    </Dialog>
  );
}

function InviteDialog({ again, guarded, onSent, onClose }: { again?: InviteInfo; guarded: Guarded; onSent: () => void; onClose: () => void }): ReactNode {
  const [choices, setChoices] = useState(() => toChoices(again?.grants ?? []));
  const [sent, setSent] = useState<{ email: string; url: string }>();
  const [copied, setCopied] = useState(false);
  if (sent) {
    return (
      <Dialog title="Convite pronto" onClose={onClose}>
        <div className="token">
          <p>Mande este link para <b>{sent.email}</b>. A pessoa cria a senha dela e já entra.</p>
          <pre className="command">{sent.url}</pre>
          <p className="muted">O link aparece só agora, serve uma vez e vale por 3 dias. Quem abrir primeiro fica com o acesso, então mande por uma conversa particular.</p>
          <div className="buttons">
            <button type="button" className="primary" onClick={() => void copyText(sent.url).then(setCopied)}>{copied ? "Copiado" : "Copiar link"}</button>
            <button type="button" onClick={onClose}>Pronto</button>
          </div>
        </div>
      </Dialog>
    );
  }
  return (
    <Dialog title={again ? "Gerar outro link" : "Convidar pessoa"} onClose={onClose}>
      <Form submit="Gerar convite" onSubmit={async ({ email }) => {
        const grants = chosenGrants(choices);
        const address = again?.email ?? email!;
        const { url } = await guarded(() => api<InviteLink>("POST", "/api/team/invites", { email: address, grants }));
        setSent({ email: address, url });
        onSent();
      }}>
        {again ? <p>Para <b>{again.email}</b>. O link de antes deixa de valer.</p> : <Field label="Email da pessoa" name="email" type="email" autoComplete="off" hint="É com ele que ela vai entrar. O painel não envia email: você recebe um link para mandar." />}
        <GrantFields choices={choices} onChange={setChoices} />
      </Form>
    </Dialog>
  );
}

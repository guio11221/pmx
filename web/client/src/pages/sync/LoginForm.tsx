import type { ReactNode } from "react";
import { Field, Form } from "@/components/Form.tsx";
import { isGitHub, siteOf, type PlacedRepo } from "@/lib/repos.ts";
import { usePanel } from "@/live/PanelContext.ts";

const TOKEN_PAGE = "https://github.com/settings/personal-access-tokens/new";
const isOpen = location.protocol === "http:" && !["localhost", "127.0.0.1"].includes(location.hostname);

/** Pede o token e o confere na hora. O painel não o guarda: ele vai direto para o servidor do projeto. */
export function LoginForm({ placed, submit, onDone }: { placed: PlacedRepo; submit: string; onDone: () => void }): ReactNode {
  const { askRepo } = usePanel();
  const { machine, repo } = placed;
  const github = isGitHub(repo);
  const send = async ({ user, token, save }: Record<string, string>) => {
    // O GitHub só olha o token, mas o Git não envia um usuário vazio.
    const { errors } = await askRepo(placed, { type: "login", user: user || "x-access-token", token: token!, save: save !== undefined });
    if (errors.length) throw new Error(errors.join("\n"));
    onDone();
  };
  return (
    <Form submit={submit} onSubmit={send}>
      <p>O servidor <b>{machine.name}</b> não tem acesso a <b>{repo.url.replace(/^https?:\/\//, "")}</b>.{" "}
        {github ? <>O GitHub não aceita a senha da conta aqui: use um token. <a href={TOKEN_PAGE} target="_blank" rel="noreferrer">Criar um token</a></> : `Entre com o usuário e o token do ${siteOf(repo)}.`}</p>
      {!github && <Field label="Usuário" name="user" autoComplete="off" maxLength={200} autoFocus />}
      <Field label={github ? "Token do GitHub" : "Token"} name="token" type="password" autoComplete="off" maxLength={2000} autoFocus={github}
        hint={github ? "Ao criar, escolha este repositório e a permissão Contents: Read-only. Para enviar commits, Read and write." : undefined} />
      <label className="sync-option">
        <input type="checkbox" name="save" />
        <span><b>Guardar neste servidor</b><small>Fica em um arquivo que só o dono do PMX lê. Sem marcar, vale até o PMX reiniciar.</small></span>
      </label>
      {isOpen && <p className="problem">Este painel está sem https, então o token passa aberto pela rede. Só continue em uma rede de confiança.</p>}
    </Form>
  );
}

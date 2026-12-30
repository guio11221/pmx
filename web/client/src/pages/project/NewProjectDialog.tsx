import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import type { FileContent, LinkSetup, SetupApp } from "@pmx/link.ts";
import { readRepoAddress } from "@pmx/repoAddress.ts";
import type { MachineInfo } from "@web/api.ts";
import { Dialog } from "@/components/Dialog.tsx";
import { Icon } from "@/components/Icon.tsx";
import { fromEditor, joinPath, toEditor } from "@/lib/files.ts";
import { duration } from "@/lib/format.ts";
import { suggestFolder, whyNoProjects } from "@/lib/projects.ts";
import { projectPath, openPage } from "@/lib/route.ts";
import { usePanel } from "@/live/PanelContext.ts";
import { Check } from "@/pages/sync/SyncDialog.tsx";
import { Terminal } from "@/pages/sync/Terminal.tsx";

interface Address {
  url: string;
  branch: string;
  /** Ausente enquanto a pessoa não mexe: segue o nome do repositório. */
  folder?: string;
}

interface Env {
  folder: string;
  /** De onde veio o texto que está na tela. */
  from?: "file" | "example";
  text: string;
  /** O que há no .env do servidor. Ausente se ele não existe. */
  saved?: FileContent;
}

interface Choices {
  name: string;
  /** A porta como foi digitada. */
  apps: Array<Omit<SetupApp, "port"> & { id: number; port: string }>;
  envs: Env[];
  install: boolean;
  build: boolean;
}

/** Cria um projeto a partir do repositório: baixa, mostra o que achou, instala e inicia. O andamento fica no servidor, então dá para fechar e voltar. */
export function NewProjectDialog({ machineId, onClose }: { machineId?: string; onClose: () => void }): ReactNode {
  const { machines, askProject } = usePanel();
  const [chosen, setChosen] = useState(machineId ?? (machines.find((m) => m.setup) ?? machines.find((m) => !whyNoProjects(m)) ?? machines[0])?.id);
  const [address, setAddress] = useState<Address>({ url: "", branch: "" });
  const [choices, setChoices] = useState<{ setup: string; value: Choices }>();
  /** A tentativa que falhou e a pessoa já viu. */
  const [seen, setSeen] = useState<number>();
  const [problem, setProblem] = useState("");
  const [sending, setSending] = useState(false);
  const machine = machines.find((m) => m.id === chosen);
  const setup = machine?.setup;
  const attempt = async (work: () => Promise<unknown>) => {
    setSending(true);
    setProblem("");
    try {
      await work();
    } catch (e) {
      setProblem((e as Error).message);
    }
    setSending(false);
  };
  const discard = (then?: () => void) => attempt(async () => { await askProject(machine!.id, { type: "close", id: setup!.id }); then?.(); });
  const failed = problem && <p className="problem" role="alert">{problem}</p>;

  let content: ReactNode;
  if (!machine) content = <p>Conecte um servidor antes de criar um projeto.</p>;
  else if (!setup) content = <AddressForm machine={machine} address={address} onChange={setAddress} onMachine={setChosen} sending={sending} problem={failed}
    onSubmit={(folder) => attempt(() => askProject(machine.id, { type: "clone", url: address.url, folder, branch: address.branch.trim() || undefined }))} />;
  else if (setup.plan && setup.sync.finishedAt !== undefined && (setup.stage === "review" || (setup.stage === "install" && seen === setup.sync.startedAt))) {
    content = <Review key={setup.id} machine={machine} setup={setup} value={choices?.setup === setup.id ? choices.value : undefined} onChange={(value) => setChoices({ setup: setup.id, value })} attempt={attempt} sending={sending} problem={failed} onDiscard={() => void discard(onClose)} />;
  } else {
    const { sync, stage, plan } = setup;
    content = (
      <>
        <Terminal place={`${machine.terminal?.user ?? ""}@${machine.name}:${setup.folder}`} sync={sync} onAnswer={(answer) => askProject(machine.id, answer).then(() => [], (e: Error) => [e.message])} />
        {sync.problem ? <p className="problem" role="alert">{sync.problem.text}{sync.problem.kind === "auth" && " Se este servidor usa uma chave SSH, comece de novo com o endereço que começa com git@."}</p>
          : sync.finishedAt === undefined ? <p className="muted">Pode fechar esta janela: o servidor continua, e você volta por Projetos.</p>
          : <p className="sync-done" role="status"><Icon name="check" />{plan!.name} está no ar. Levou {duration(sync.finishedAt - sync.startedAt)}.</p>}
        {failed}
        {sync.finishedAt !== undefined && (
          <div className="buttons dialog-buttons">
            {stage === "done" ? <button type="button" className="primary" disabled={sending} onClick={() => void discard(() => { openPage(projectPath(machine.id, plan!.name)); onClose(); })}>Abrir o projeto</button>
              : stage === "clone" ? <button type="button" className="primary" disabled={sending} onClick={() => void discard()}>Voltar ao endereço</button>
              : <button type="button" className="primary" onClick={() => setSeen(sync.startedAt)}>Voltar e corrigir</button>}
          </div>
        )}
      </>
    );
  }
  return <Dialog title="Novo projeto" onClose={() => { if (setup?.stage === "done") void discard(); onClose(); }}><div className="sync">{content}</div></Dialog>;
}

interface StepProps {
  machine: MachineInfo;
  sending: boolean;
  problem: ReactNode;
}

function AddressForm({ machine, address, onChange, onMachine, onSubmit, sending, problem }: StepProps & { address: Address; onChange: (address: Address) => void; onMachine: (id: string) => void; onSubmit: (folder: string) => void }): ReactNode {
  const { machines } = usePanel();
  const reason = whyNoProjects(machine);
  const { name, wrong } = nameOf(address.url);
  const folder = address.folder ?? (name ? suggestFolder(machine, name) : "");
  const submit = (event: FormEvent) => {
    event.preventDefault();
    onSubmit(folder);
  };
  return (
    <form className="form" onSubmit={submit}>
      {machines.length > 1 && <label className="field"><span>Servidor</span><select value={machine.id} onChange={(e) => onMachine(e.target.value)}>{machines.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select></label>}
      {reason ? <div><p>{reason.text}</p>{reason.command && <p><code>{reason.command}</code></p>}</div> : (
        <>
          <label className="field"><span>Endereço do repositório</span>
            <input type="text" required autoFocus placeholder="https://github.com/ana/loja" autoComplete="off" autoCapitalize="none" spellCheck={false} maxLength={2000} value={address.url} onChange={(e) => onChange({ ...address, url: e.target.value })} />
            <small data-kind={address.url && wrong ? "wait" : undefined}>{address.url && wrong ? wrong : "Copie do GitHub. Se este servidor já tem uma chave SSH, use o que começa com git@."}</small>
          </label>
          <div className="setup-pair">
            <label className="field"><span>Pasta no servidor</span><input type="text" required autoComplete="off" autoCapitalize="none" spellCheck={false} placeholder="/srv/loja" value={folder} onChange={(e) => onChange({ ...address, folder: e.target.value })} /></label>
            <label className="field"><span>Ramo</span><input type="text" placeholder="o principal" autoComplete="off" autoCapitalize="none" spellCheck={false} maxLength={255} value={address.branch} onChange={(e) => onChange({ ...address, branch: e.target.value })} /></label>
          </div>
          {problem}
          <div className="buttons dialog-buttons"><button type="submit" className="primary" disabled={sending || !name}>Baixar o projeto</button></div>
          <p className="muted">Nada do projeto roda agora. Depois de baixar, você confere os apps e o .env.</p>
        </>
      )}
    </form>
  );
}

function nameOf(url: string): { name?: string; wrong?: string } {
  try {
    return { name: readRepoAddress(url).name };
  } catch (e) {
    return { wrong: (e as Error).message };
  }
}

function Review({ machine, setup, value, onChange, attempt, sending, problem, onDiscard }: StepProps & {
  setup: LinkSetup; value?: Choices; onChange: (value: Choices) => void; attempt: (work: () => Promise<unknown>) => Promise<void>; onDiscard: () => void;
}): ReactNode {
  const { askFile, askProject } = usePanel();
  const plan = setup.plan!;
  const [failure, setFailure] = useState("");
  const load = () => {
    setFailure("");
    const read = (folder: string, name: string) => askFile<FileContent>(machine.id, { type: "read", path: joinPath(folder, name) });
    Promise.all(plan.envs.map(async ({ folder, exists, example }): Promise<Env> => {
      if (exists) return { folder, from: "file", ...await read(folder, ".env").then((saved) => ({ saved, text: toEditor(saved.content) })) };
      return example ? { folder, from: "example", text: toEditor((await read(folder, example)).content) } : { folder, text: "" };
    })).then((envs) => onChange({
      name: plan.name, envs, install: plan.install, build: plan.build,
      apps: plan.apps.length ? plan.apps.map((app, id) => ({ ...app, id, port: String(app.port ?? "") })) : [{ id: 0, name: plan.name, command: "", port: "" }],
    }), (e: Error) => setFailure(e.message));
  };
  useEffect(() => { if (!value) load(); }, []);
  if (!value) return failure ? <><p className="problem">{failure}</p><div className="buttons dialog-buttons"><button type="button" onClick={load}>Tentar de novo</button></div></> : <p className="muted">Lendo o projeto…</p>;

  const { name, apps, envs, install, build } = value;
  const set = (part: Partial<Choices>) => onChange({ ...value, ...part });
  const setApp = (id: number, part: Partial<Choices["apps"][number]>) => set({ apps: apps.map((app) => (app.id === id ? { ...app, ...part } : app)) });
  const submit = (event: FormEvent) => {
    event.preventDefault();
    void attempt(async () => {
      const written: Env[] = [];
      for (const env of envs) {
        const content = fromEditor(env.text, env.saved?.content ?? "");
        // Sem nada digitado, não cria um arquivo vazio.
        if (env.saved ? content === env.saved.content : !content.trim()) { written.push(env); continue; }
        const { version } = await askFile<{ version: string }>(machine.id, { type: "write", path: joinPath(env.folder, ".env"), content, version: env.saved?.version });
        written.push({ ...env, from: "file", saved: { content, version } });
        // Já está no servidor: se o próximo falhar, a nova tentativa parte daqui.
        set({ envs: [...written, ...envs.slice(written.length)] });
      }
      await askProject(machine.id, { type: "install", id: setup.id, name, install, build, apps: apps.map(({ name, command, cwd, port }) => ({ name, command, cwd: cwd || undefined, port: port ? Number(port) : undefined })) });
    });
  };
  const text = { type: "text", required: true, autoComplete: "off", autoCapitalize: "none", spellCheck: false } as const;
  const withFolders = apps.some((app) => app.cwd);
  return (
    <form className="sync setup" onSubmit={submit}>
      <p className="sync-where"><span>{setup.url.replace(/^https?:\/\//, "")}</span><code>{setup.folder}</code></p>
      {plan.fromFile ? <p>O repositório tem um <code>pmx.json</code>, que já diz como o projeto roda. Para mudar os apps, mude o arquivo.</p> : (
        <label className="field"><span>Nome do projeto</span><input {...text} maxLength={100} value={name} onChange={(e) => set({ name: e.target.value })} /></label>
      )}
      <section>
        <h3>Apps</h3>
        {!plan.fromFile && !plan.apps.length && <p className="problem">Não descobri como este projeto roda. Escreva o comando que você usaria no terminal.</p>}
        <ul className="setup-apps" data-folders={withFolders || undefined}>
          <li aria-hidden="true"><small>Nome</small><small>Comando</small>{withFolders && <small>Pasta</small>}<small>Porta</small></li>
          {apps.map((app) => (
            <li key={app.id}>
              <input {...text} aria-label="Nome do app" placeholder="api" readOnly={plan.fromFile} value={app.name} onChange={(e) => setApp(app.id, { name: e.target.value })} />
              <input {...text} aria-label="Comando" placeholder="npm start" readOnly={plan.fromFile} maxLength={1900} value={app.command} onChange={(e) => setApp(app.id, { command: e.target.value })} />
              {withFolders && <input {...text} required={false} aria-label="Pasta" placeholder="." readOnly={plan.fromFile} value={app.cwd ?? ""} onChange={(e) => setApp(app.id, { cwd: e.target.value })} />}
              <input {...text} required={false} aria-label="Porta" inputMode="numeric" pattern="[0-9]{1,5}" title="Um número de 1 a 65535" placeholder="–" readOnly={plan.fromFile} value={app.port} onChange={(e) => setApp(app.id, { port: e.target.value.trim() })} />
              {!plan.fromFile && <button type="button" className="icon-button" aria-label={`Tirar ${app.name}`} title="Tirar" disabled={apps.length === 1} onClick={() => set({ apps: apps.filter((a) => a !== app) })}><Icon name="trash" /></button>}
            </li>
          ))}
        </ul>
        {!plan.fromFile && <button type="button" onClick={() => set({ apps: [...apps, { id: Math.max(...apps.map((a) => a.id)) + 1, name: "", command: "", port: "" }] })}><Icon name="plus" />Outro app</button>}
        <p className="muted">Com a porta, o PMX confere se ela está livre e a passa ao app como PORT.</p>
      </section>
      {envs.map((env, i) => (
        <label key={env.folder} className="field setup-env">
          <span>.env{envs.length > 1 && ` de ${env.folder.slice(setup.folder.length + 1) || "."}`}</span>
          <textarea rows={Math.min(12, Math.max(4, env.text.split("\n").length))} spellCheck={false} autoCapitalize="none" autoComplete="off" placeholder={"DATABASE_URL=\nJWT_SECRET="} value={env.text} onChange={(e) => set({ envs: envs.map((old, j) => (i === j ? { ...old, text: e.target.value } : old)) })} />
          <small>{env.from === "example" ? "Veio do arquivo de exemplo do repositório: troque pelos valores deste servidor." : env.from === "file" ? "É o que já está no servidor." : "Se o projeto usa um, cole aqui. O painel não guarda o conteúdo."}</small>
        </label>
      ))}
      {(plan.install || plan.build) && (
        <div className="sync-options">
          {plan.install && <Check label="Instalar as dependências" hint="Pelo gerenciador que o projeto usa: npm, pnpm, yarn ou bun." checked={install} onChange={(install) => set({ install })} />}
          {plan.build && <Check label="Compilar" hint="Roda o script build. Se falhar, nada é iniciado." checked={build} onChange={(build) => set({ build })} />}
        </div>
      )}
      {problem}
      <div className="buttons dialog-buttons">
        <button type="button" title="A pasta baixada continua no servidor" onClick={onDiscard}>Desistir</button>
        <button type="submit" className="primary" disabled={sending}><Icon name="start" />{install ? (build ? "Instalar, compilar e iniciar" : "Instalar e iniciar") : build ? "Compilar e iniciar" : "Cadastrar e iniciar"}</button>
      </div>
    </form>
  );
}

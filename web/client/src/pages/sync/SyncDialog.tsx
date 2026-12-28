import { useEffect, useRef, useState, type ReactNode } from "react";
import type { LinkCommit, LinkRepo, RepoSync, SyncOptions, SyncStep, SyncStepStatus } from "@pmx/link.ts";
import { Dialog } from "@/components/Dialog.tsx";
import { Icon } from "@/components/Icon.tsx";
import { StatusLabel } from "@/components/Status.tsx";
import type { Kind } from "@/lib/appStatus.ts";
import { ago, duration, plural } from "@/lib/format.ts";
import { defaultOptions, describeRepo, repoId, repoName, siteOf, stateOf, type PlacedRepo } from "@/lib/repos.ts";
import { usePanel } from "@/live/PanelContext.ts";
import { LoginForm } from "./LoginForm.tsx";

const STEPS: Record<SyncStepStatus, { kind: Kind; label: string }> = {
  waiting: { kind: "off", label: "na fila" }, running: { kind: "wait", label: "rodando" }, done: { kind: "ok", label: "feito" }, skipped: { kind: "off", label: "não precisou" }, failed: { kind: "bad", label: "falhou" },
};

/** Compara um projeto com o GitHub, sincroniza e mostra cada comando enquanto ele roda no servidor. */
export function SyncDialog({ opened, onClose }: { opened: PlacedRepo; onClose: () => void }): ReactNode {
  const { machines, askRepo } = usePanel();
  // O que abriu a janela é uma foto: o andamento vem do estado ao vivo.
  const machine = machines.find((m) => m.id === opened.machine.id);
  const repo = machine?.repos.find((r) => r.root === opened.repo.root);
  // Uma que terminou antes de abrir já não interessa.
  const [seen, setSeen] = useState(opened.repo.sync?.finishedAt ? opened.repo.sync.startedAt : undefined);
  const [chosen, setChosen] = useState<Partial<SyncOptions>>({});
  const [problem, setProblem] = useState("");
  const [asking, setAsking] = useState<"check" | "sync">();
  const title = `Sincronizar ${repoName(opened.repo)}`;
  if (!machine || !repo) {
    return <Dialog title={title} onClose={onClose}><p>O servidor está desconectado do painel. Se uma sincronização tinha começado, ela continua nele, e o resultado aparece aqui quando ele voltar.</p></Dialog>;
  }
  const placed = { machine, repo };
  const options = { ...defaultOptions(placed), ...chosen };
  const ask = async (kind: "check" | "sync") => {
    setProblem("");
    setAsking(kind);
    const { errors } = await askRepo(placed, kind === "check" ? { type: "check" } : { type: "sync", options });
    setProblem(errors.join("\n"));
    setAsking(undefined);
  };
  const { sync } = repo;
  const running = sync !== undefined && sync.finishedAt === undefined;
  const showing = sync && (running || sync.startedAt !== seen) ? sync : undefined;
  const state = stateOf(repo);

  let content: ReactNode;
  if (showing) {
    content = (
      <>
        <Steps sync={showing} />
        {showing.problem?.kind === "auth" && repo.canLogin ? <LoginForm placed={placed} submit="Entrar e continuar" onDone={() => void ask("sync")} />
          : showing.problem ? <p className="problem" role="alert">{showing.problem.text}</p>
          : running ? <p className="muted">Pode fechar esta janela: a sincronização continua no servidor.</p>
          : <p className="sync-done" role="status"><Icon name="check" />{showing.steps.some((s) => s.status === "done" && !s.command.startsWith("git fetch")) ? `Pronto em ${duration(showing.finishedAt! - showing.startedAt)}.` : "Já estava em dia."}</p>}
        {!running && (
          <div className="buttons dialog-buttons">
            {showing.problem && <button type="button" onClick={() => setSeen(showing.startedAt)}>Voltar às opções</button>}
            <button type="button" className={showing.problem ? undefined : "primary"} onClick={onClose}>Fechar</button>
          </div>
        )}
      </>
    );
  } else if (state === "login") {
    content = repo.canLogin
      ? <LoginForm placed={placed} submit="Entrar" onDone={() => {}} />
      : <p className="problem">Este servidor não tem acesso ao repositório, e o endereço dele não aceita um token. Configure a chave SSH no próprio servidor.</p>;
  } else {
    const canSync = state === "behind" || state === "unfinished" || state === "ahead";
    content = (
      <>
        <Where repo={repo} />
        <p className={state === "synced" && !repo.problem ? "sync-done" : undefined}>{state === "synced" && !repo.problem && <Icon name="check" />}{state === "blocked" ? repo.problem!.text : `${describeRepo(repo)}.`}</p>
        <Commits title={`Novos no ${siteOf(repo)}`} commits={repo.incoming} total={repo.behind} />
        <Commits title="Só neste servidor" commits={repo.outgoing} total={repo.ahead} />
        {state === "diverged" && <p className="problem">Juntar os dois lados exige escolhas, então faça no terminal do servidor, com <code>git pull</code>, na pasta <code>{repo.root}</code>.</p>}
        {canSync && <Options repo={repo} options={options} onChange={(part) => setChosen({ ...chosen, ...part })} />}
        {problem && <p className="problem" role="alert">{problem}</p>}
        <div className="buttons dialog-buttons">
          {repo.savedLogin && <button type="button" onClick={() => void askRepo(placed, { type: "forget-login" })}>Esquecer o token</button>}
          <button type="button" disabled={asking !== undefined} onClick={() => void ask("check")}>{asking === "check" ? "Conferindo…" : "Conferir agora"}</button>
          {canSync && <button type="button" className="primary" disabled={asking !== undefined || (state === "ahead" && !options.push)} onClick={() => void ask("sync")}><Icon name="sync" />{state === "ahead" ? `Enviar para o ${siteOf(repo)}` : state === "unfinished" ? "Continuar" : "Sincronizar agora"}</button>}
        </div>
      </>
    );
  }
  return <Dialog key={repoId(opened)} title={title} onClose={onClose}><div className="sync">{content}</div></Dialog>;
}

function Where({ repo }: { repo: LinkRepo }): ReactNode {
  const isLink = /^https?:/.test(repo.url);
  return (
    <p className="sync-where">
      {repo.url && (isLink ? <a href={repo.url} target="_blank" rel="noreferrer">{repo.url.replace(/^https?:\/\//, "")}</a> : <span>{repo.url}</span>)}
      {repo.branch && <span>ramo <b>{repo.branch}</b></span>}
      <code>{repo.root}</code>
    </p>
  );
}

function Commits({ title, commits, total }: { title: string; commits: LinkCommit[]; total: number }): ReactNode {
  if (!commits.length) return null;
  return (
    <section>
      <h3>{title}</h3>
      <ol className="commits">
        {commits.map((c) => <li key={c.id}><code>{c.id}</code><span title={c.title}>{c.title}</span><small>{c.author}, {ago(c.at)}</small></li>)}
      </ol>
      {total > commits.length && <small>e mais {plural(total - commits.length, "anterior", "anteriores")}</small>}
    </section>
  );
}

function Options({ repo, options, onChange }: { repo: LinkRepo; options: SyncOptions; onChange: (part: Partial<SyncOptions>) => void }): ReactNode {
  const updates = repo.behind > 0 || repo.unfinished;
  const option = (name: keyof SyncOptions, label: string, hint: string) => (
    <label className="sync-option">
      <input type="checkbox" checked={options[name]} onChange={(e) => onChange({ [name]: e.target.checked })} />
      <span><b>{label}</b><small>{hint}</small></span>
    </label>
  );
  return (
    <div className="sync-options">
      {repo.behind > 0 && repo.changed > 0 && option("stash", `Guardar antes ${plural(repo.changed, "arquivo alterado", "arquivos alterados")} aqui`, "Tira do caminho com git stash. Para trazer de volta, rode git stash pop no servidor.")}
      {repo.ahead > 0 && !repo.behind && option("push", "Enviar os commits deste servidor", `Eles passam a aparecer no ${siteOf(repo)} para todos do repositório.`)}
      {updates && option("install", "Instalar as dependências", "Só roda se elas mudaram.")}
      {updates && repo.canBuild && option("build", "Compilar", "Roda o script build. Se falhar, os apps não são reiniciados.")}
      {updates && option("restart", "Reiniciar os apps", "Só os que estão rodando. Eles ficam fora do ar por alguns segundos.")}
    </div>
  );
}

function Steps({ sync }: { sync: RepoSync }): ReactNode {
  return <ol className="sync-steps" aria-live="polite">{sync.steps.map((step, i) => <Step key={i} step={step} />)}</ol>;
}

function Step({ step }: { step: SyncStep }): ReactNode {
  const { kind, label } = STEPS[step.status];
  const output = useRef<HTMLPreElement>(null);
  // Como em um terminal: a última linha fica à vista.
  useEffect(() => {
    if (output.current) output.current.scrollTop = output.current.scrollHeight;
  }, [step.output, step.status]);
  const busy = step.status === "running" || step.status === "failed";
  return (
    <li>
      <p><b>{step.title}</b><StatusLabel kind={kind}>{label}</StatusLabel></p>
      {step.output
        // A chave refaz o quadro ao mudar de situação: abre enquanto roda ou se falhar, e fecha ao terminar.
        ? <details key={step.status} open={busy}><summary><code>{step.command}</code></summary><pre ref={output} className="output">{step.output}</pre></details>
        : <code>{step.command}</code>}
    </li>
  );
}

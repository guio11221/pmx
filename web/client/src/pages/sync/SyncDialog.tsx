import { useEffect, useRef, useState, type ReactNode } from "react";
import type { LinkBranch, LinkCommit, LinkRepo, RepoRelease, RepoSync, SyncOptions } from "@pmx/link.ts";
import { Dialog } from "@/components/Dialog.tsx";
import { Icon } from "@/components/Icon.tsx";
import { ago, duration, plural } from "@/lib/format.ts";
import { canUndo, defaultOptions, describeRepo, releaseOf, repoId, repoName, siteOf, stateOf, type PlacedRepo } from "@/lib/repos.ts";
import { usePanel } from "@/live/PanelContext.ts";
import { Terminal } from "./Terminal.tsx";

type Kind = "check" | "connect" | "sync" | "undo" | "switch";
const MANY_BRANCHES = 8;

/** Compara um projeto com o GitHub, mostra o que vai mudar e sincroniza, em um terminal do servidor. */
export function SyncDialog({ opened, branches, onClose }: { opened: PlacedRepo; /** Já abre na troca de ramo. */ branches?: boolean; onClose: () => void }): ReactNode {
  const { machines, askRepo, dismissRelease } = usePanel();
  // O que abriu a janela é uma foto: o andamento vem do estado ao vivo.
  const machine = machines.find((m) => m.id === opened.machine.id);
  const repo = machine?.repos.find((r) => r.root === opened.repo.root);
  // Uma que terminou antes de abrir já não interessa.
  const [seen, setSeen] = useState(opened.repo.sync?.finishedAt ? opened.repo.sync.startedAt : undefined);
  const [chosen, setChosen] = useState<Partial<SyncOptions>>({});
  const [problem, setProblem] = useState("");
  /** A pessoa está decidindo se volta para a versão anterior. */
  const [leaving, setLeaving] = useState(false);
  const [stash, setStash] = useState(false);
  /** A pessoa está escolhendo outro ramo. */
  const [changing, setChanging] = useState(branches === true);
  const [branch, setBranch] = useState("");
  const [asking, setAsking] = useState<Kind>();
  const connected = useRef(false);
  const mustConnect = repo !== undefined && stateOf(repo) === "login";
  // Sem acesso, já começa pelo git fetch: ele usa as chaves do servidor e pergunta o que faltar.
  useEffect(() => {
    if (!mustConnect || connected.current) return;
    connected.current = true;
    void ask("connect");
  }, [mustConnect]);
  const title = `Sincronizar ${repoName(opened.repo)}`;
  async function ask(kind: Kind): Promise<void> {
    if (!machine || !repo) return;
    setProblem("");
    setAsking(kind);
    const { errors } = await askRepo({ machine, repo }, kind === "sync" ? { type: "sync", options: { ...defaultOptions({ machine, repo }), ...chosen } } : kind === "undo" ? { type: "undo", stash } : kind === "switch" ? { type: "switch", branch, options: { ...defaultOptions({ machine, repo }), push: false, stash, ...chosen } } : { type: kind });
    if (!errors.length) {
      if (kind === "undo") setLeaving(false);
      if (kind === "switch") setChanging(false);
    }
    setProblem(errors.join("\n"));
    setAsking(undefined);
  }
  if (!machine || !repo) {
    return <Dialog title={title} onClose={onClose}><p>O servidor está desconectado do painel. Se uma sincronização tinha começado, ela continua nele, e o resultado aparece aqui quando ele voltar.</p></Dialog>;
  }
  const placed = { machine, repo };
  const options = { ...defaultOptions(placed), ...chosen };
  const { sync } = repo;
  const running = sync !== undefined && sync.finishedAt === undefined;
  const showing = sync && (running || (sync.startedAt !== seen && !(sync.fetchOnly && !sync.problem))) ? sync : undefined;
  const release = releaseOf(placed);
  const state = stateOf(repo, release);
  const goBack = canUndo(repo) && <button type="button" disabled={asking !== undefined} onClick={() => { setProblem(""); setLeaving(true); }}>Voltar à versão anterior</button>;

  let content: ReactNode;
  if (leaving && repo.release && !running) {
    content = (
      <>
        <Versions release={repo.release} />
        <p>O código volta para a versão de antes, com as mesmas etapas da atualização: instalar as dependências, se elas mudaram, compilar e reiniciar os apps. Eles ficam fora do ar por alguns segundos.</p>
        <p className="undo-warning"><Icon name="issues" /><span>O banco de dados não volta. Se a atualização mudou tabelas, confira antes se a versão anterior ainda funciona com elas.</span></p>
        {repo.changed > 0 && <div className="sync-options"><label className="sync-option"><input type="checkbox" checked={stash} onChange={(e) => setStash(e.target.checked)} /><span><b>Guardar antes {plural(repo.changed, "arquivo alterado", "arquivos alterados")} aqui</b><small>Só é preciso se atrapalharem a volta. Para trazer de volta, rode git stash pop no servidor.</small></span></label></div>}
        {problem && <p className="problem" role="alert">{problem}</p>}
        <div className="buttons dialog-buttons">
          <button type="button" onClick={() => setLeaving(false)}>Cancelar</button>
          <button type="button" className="danger solid" disabled={asking !== undefined} onClick={() => void ask("undo")}>Voltar para {repo.release.from.id}</button>
        </div>
      </>
    );
  } else if (changing && !running) {
    content = (
      <>
        <Branches placed={placed} chosen={branch} onChoose={setBranch} />
        <p>O servidor passa para o código desse ramo e roda as etapas abaixo. Se não der certo, você pode voltar ao ramo <b>{repo.branch}</b>.</p>
        <div className="sync-options">
          {repo.changed > 0 && <Check label={`Guardar antes ${plural(repo.changed, "arquivo alterado", "arquivos alterados")} aqui`} hint="Só é preciso se atrapalharem a troca. Para trazer de volta, rode git stash pop no servidor." checked={stash} onChange={setStash} />}
          <UpdateOptions options={options} onChange={(part) => setChosen({ ...chosen, ...part })} />
        </div>
        {problem && <p className="problem" role="alert">{problem}</p>}
        <div className="buttons dialog-buttons">
          <button type="button" onClick={() => { setProblem(""); setChanging(false); }}>Cancelar</button>
          <button type="button" className="primary" disabled={asking !== undefined || !branch || branch === repo.branch} onClick={() => void ask("switch")}>{branch && branch !== repo.branch ? `Trocar para ${branch}` : "Trocar de ramo"}</button>
        </div>
      </>
    );
  } else if (showing) {
    content = (
      <>
        <Terminal place={`${repo.user}@${machine.name}:${repo.root}`} sync={showing} onAnswer={async (answer) => (await askRepo(placed, answer)).errors} />
        {showing.problem ? <p className="problem" role="alert">{showing.problem.text}</p>
          : running ? <p className="muted">Pode fechar esta janela: o comando continua no servidor.</p>
          : <p className="sync-done" role="status"><Icon name="check" />{showing.steps.some((s) => s.status === "done" && !s.command.startsWith("git fetch")) ? `Pronto em ${duration(showing.finishedAt! - showing.startedAt)}. ${showing.undo ? "Os apps estão na versão anterior." : release ? "O painel acompanha os apps por 10 minutos e avisa se piorarem." : ""}` : "Já estava em dia."}</p>}
        {!running && (
          <div className="buttons dialog-buttons">
            {showing.problem && !showing.fetchOnly && !showing.undo && goBack}
            {showing.problem && !showing.fetchOnly && <button type="button" onClick={() => setSeen(showing.startedAt)}>Voltar às opções</button>}
            <button type="button" className={showing.problem ? undefined : "primary"} onClick={onClose}>Fechar</button>
            {showing.problem && <button type="button" className="primary" disabled={asking !== undefined} onClick={() => switched(showing) ? (setProblem(""), setChanging(true)) : void ask(showing.fetchOnly ? "connect" : showing.undo ? "undo" : "sync")}>Tentar de novo</button>}
          </div>
        )}
      </>
    );
  } else if (state === "login") {
    content = problem ? <p className="problem" role="alert">{problem}</p> : <p className="muted">Abrindo o terminal do servidor…</p>;
  } else {
    const halfBack = state === "unfinished" && repo.release?.undoneAt !== undefined;
    const canSync = !halfBack && (state === "behind" || state === "held" || state === "unfinished" || state === "ahead" || (state === "worse" && repo.behind > 0 && !repo.ahead));
    content = (
      <>
        <Where repo={repo} onChange={machine.terminal?.projects ? () => { setProblem(""); setChanging(true); } : undefined} />
        <p className={state === "worse" ? "problem" : state === "synced" && !repo.problem ? "sync-done" : undefined}>{state === "synced" && !repo.problem && <Icon name="check" />}{state === "blocked" ? repo.problem!.text : `${describeRepo(repo, release)}.`}</p>
        {repo.release && canUndo(repo) && <Versions release={repo.release} />}
        <Commits title={state === "held" ? "Ficaram de fora" : `Novos no ${siteOf(repo)}`} commits={repo.incoming} total={repo.behind} />
        <Commits title="Só neste servidor" commits={repo.outgoing} total={repo.ahead} />
        {state === "diverged" && <p className="problem">Juntar os dois lados exige escolhas, então faça no terminal do servidor, com <code>git pull</code>, na pasta <code>{repo.root}</code>.</p>}
        {canSync && <Options repo={repo} options={options} onChange={(part) => setChosen({ ...chosen, ...part })} />}
        {problem && <p className="problem" role="alert">{problem}</p>}
        <div className="buttons dialog-buttons">
          {repo.savedAnswers && <button type="button" onClick={() => void askRepo(placed, { type: "forget" })}>Esquecer a senha</button>}
          {state === "worse" && <button type="button" onClick={() => dismissRelease(release!.id)}>Ficar com esta versão</button>}
          {halfBack ? <button type="button" className="primary" disabled={asking !== undefined} onClick={() => void ask("undo")}>Continuar a volta</button> : goBack}
          <button type="button" disabled={asking !== undefined} onClick={() => void ask("check")}>{asking === "check" ? "Conferindo…" : "Conferir agora"}</button>
          {canSync && <button type="button" className="primary" disabled={asking !== undefined || (state === "ahead" && !options.push)} onClick={() => void ask("sync")}><Icon name="sync" />{state === "ahead" ? `Enviar para o ${siteOf(repo)}` : state === "unfinished" ? "Continuar" : state === "held" ? "Baixar de novo" : "Sincronizar agora"}</button>}
        </div>
      </>
    );
  }
  return <Dialog key={repoId(opened)} title={title} onClose={onClose}><div className="sync">{content}</div></Dialog>;
}

/** Uma troca de ramo que parou antes de trocar: tentar de novo é escolher o ramo de novo. */
const switched = ({ steps }: RepoSync): boolean => steps.some((s) => s.command.startsWith("git checkout ") && s.status !== "done");

/** Os ramos do repositório, do mais novo para o mais antigo. */
function Branches({ placed, chosen, onChoose }: { placed: PlacedRepo; chosen: string; onChoose: (name: string) => void }): ReactNode {
  const { askRepo } = usePanel();
  const [list, setList] = useState<LinkBranch[]>();
  const [problem, setProblem] = useState<string>();
  const [query, setQuery] = useState("");
  useEffect(() => {
    void askRepo(placed, { type: "branches" }).then(({ errors, output }) => (output ? setList(JSON.parse(output)) : setProblem(errors.join("\n"))));
  }, []);
  if (!list) return <p className={problem ? "problem" : "muted"}>{problem ?? "Buscando os ramos no repositório…"}</p>;
  const shown = list.filter((b) => b.name.toLowerCase().includes(query.trim().toLowerCase()));
  return (
    <section>
      {list.length > MANY_BRANCHES && <input type="search" className="branch-search" placeholder="Buscar ramo" aria-label="Buscar ramo" value={query} onChange={(e) => setQuery(e.target.value)} />}
      <ul className="branches" role="radiogroup" aria-label="Ramos">
        {shown.map(({ name, title, at }) => (
          <li key={name}><label>
            <input type="radio" name="branch" checked={name === (chosen || placed.repo.branch)} onChange={() => onChoose(name)} />
            <b>{name}</b><span title={title}>{title}</span><small>{name === placed.repo.branch ? "atual" : ago(at)}</small>
          </label></li>
        ))}
      </ul>
      {!shown.length && <p className="muted">Nenhum ramo com esse nome.</p>}
    </section>
  );
}

function Where({ repo, onChange }: { repo: LinkRepo; onChange?: () => void }): ReactNode {
  const isLink = /^https?:/.test(repo.url);
  return (
    <p className="sync-where">
      {repo.url && (isLink ? <a href={repo.url} target="_blank" rel="noreferrer">{repo.url.replace(/^https?:\/\//, "")}</a> : <span>{repo.url}</span>)}
      {repo.branch && <span>ramo <b>{repo.branch}</b>{onChange && <> <button type="button" className="link-button" onClick={onChange}>trocar</button></>}</span>}
      <code>{repo.root}</code>
    </p>
  );
}

/** A versão que está no ar e a de antes dela. */
function Versions({ release: { from, to, at, fromBranch } }: { release: RepoRelease }): ReactNode {
  return (
    <section>
      <h3>Versões</h3>
      <ol className="commits">
        <li><code>{to.id}</code><span title={to.title}>{to.title}</span><small>desta atualização, {ago(at)}</small></li>
        <li><code>{from.id}</code><span title={from.title}>{from.title}</span><small>{fromBranch ? `a anterior, no ramo ${fromBranch}` : "a anterior"}</small></li>
      </ol>
    </section>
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
  const option = (name: keyof SyncOptions, label: string, hint: string) => <Check label={label} hint={hint} checked={options[name]} onChange={(on) => onChange({ [name]: on })} />;
  return (
    <div className="sync-options">
      {repo.behind > 0 && repo.changed > 0 && option("stash", `Guardar antes ${plural(repo.changed, "arquivo alterado", "arquivos alterados")} aqui`, "Tira do caminho com git stash. Para trazer de volta, rode git stash pop no servidor.")}
      {repo.ahead > 0 && !repo.behind && option("push", "Enviar os commits deste servidor", `Eles passam a aparecer no ${siteOf(repo)} para todos do repositório.`)}
      {updates && <UpdateOptions options={options} onChange={onChange} />}
    </div>
  );
}

function UpdateOptions({ options, onChange }: { options: SyncOptions; onChange: (part: Partial<SyncOptions>) => void }): ReactNode {
  return (
    <>
      <Check label="Instalar as dependências" hint="Só roda se elas mudaram." checked={options.install} onChange={(install) => onChange({ install })} />
      <Check label="Compilar" hint="Roda o script build, se o projeto tiver um. Se falhar, os apps não são reiniciados." checked={options.build} onChange={(build) => onChange({ build })} />
      <Check label="Reiniciar os apps" hint="Só os que estão rodando. Eles ficam fora do ar por alguns segundos." checked={options.restart} onChange={(restart) => onChange({ restart })} />
    </>
  );
}

export function Check({ label, hint, checked, onChange }: { label: ReactNode; hint: ReactNode; checked: boolean; onChange: (on: boolean) => void }): ReactNode {
  return (
    <label className="sync-option">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span><b>{label}</b><small>{hint}</small></span>
    </label>
  );
}

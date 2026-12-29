import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import type { RepoQuestion, RepoSync, SyncStep } from "@pmx/link.ts";
import { Icon } from "@/components/Icon.tsx";
import { StatusLabel } from "@/components/Status.tsx";
import { isUnsafe } from "@/lib/browser.ts";

export type Answer = { type: "answer"; id: string; value: string; remember: boolean } | { type: "cancel" };
interface Props {
  /** Quem roda os comandos e onde, como em um terminal: "ana@servidor:/srv/loja". */
  place: string;
  sync: RepoSync;
  /** Devolve os erros. */
  onAnswer: (answer: Answer) => Promise<string[]>;
}

const TOKEN_PAGE = "https://github.com/settings/personal-access-tokens/new";
const hasRun = ({ status }: SyncStep): boolean => status !== "waiting" && status !== "skipped";

/** Os comandos como em um terminal do servidor. Se o Git perguntar algo, a resposta é digitada aqui mesmo. */
export function Terminal({ place, sync, onAnswer }: Props): ReactNode {
  const screen = useRef<HTMLDivElement>(null);
  const running = sync.finishedAt === undefined;
  const current = sync.steps.findIndex((s) => s.status === "running");
  // Como em um terminal: a última linha fica à vista.
  useEffect(() => {
    if (screen.current) screen.current.scrollTop = screen.current.scrollHeight;
  }, [sync]);
  return (
    <section className="sync-terminal" aria-label="Terminal">
      <header>
        <code>{place}</code>
        {running ? <StatusLabel kind="wait">{sync.question ? "esperando você" : current < 0 ? "começando" : sync.steps.length > 1 ? `${current + 1} de ${sync.steps.length}: ${sync.steps[current]!.title}` : sync.steps[current]!.title}</StatusLabel>
          : <StatusLabel kind={sync.problem ? "bad" : "ok"}>{sync.problem ? "parou" : "concluído"}</StatusLabel>}
      </header>
      <div className="terminal-screen" ref={screen} role="log" tabIndex={0}>
        {sync.steps.filter(hasRun).map((step, i) => (
          <div key={i}>
            <p><b>$</b> {step.command}</p>
            {step.output && <pre data-failed={step.status === "failed" || undefined}>{step.output}</pre>}
          </div>
        ))}
        {sync.question ? <Prompt key={sync.question.id} question={sync.question} onAnswer={onAnswer} /> : running && <i className="terminal-cursor" aria-hidden="true" />}
      </div>
    </section>
  );
}

function Prompt({ question, onAnswer }: { question: RepoQuestion; onAnswer: Props["onAnswer"] }): ReactNode {
  const [value, setValue] = useState("");
  const [remember, setRemember] = useState(false);
  const [sending, setSending] = useState(false);
  const [problem, setProblem] = useState("");
  const confirms = /\(yes\/no/i.test(question.text);
  const send = async (answer: string) => {
    setSending(true);
    const errors = await onAnswer(answer ? { type: "answer", id: question.id, value: answer, remember } : { type: "cancel" });
    setProblem(errors.join("\n"));
    setSending(false);
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (value) void send(value);
  };
  return (
    <form className="terminal-prompt" onSubmit={submit} autoComplete="off">
      <label>
        <span>{question.text}</span>
        {!confirms && <input type={question.secret ? "password" : "text"} name="answer" autoFocus autoComplete="off" autoCapitalize="none" spellCheck={false} maxLength={2000} value={value} onChange={(e) => setValue(e.target.value)} />}
      </label>
      <Hint question={question} />
      {!confirms && <label className="terminal-remember"><input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} />Lembrar neste servidor</label>}
      {problem && <p className="terminal-problem" role="alert">{problem}</p>}
      <div className="buttons">
        {confirms ? <button type="button" className="primary" autoFocus disabled={sending} onClick={() => void send("yes")}>Confiar e continuar</button> : <button type="submit" className="primary" disabled={sending || !value}>Enviar</button>}
        <button type="button" disabled={sending} onClick={() => void send("")}>Cancelar</button>
      </div>
    </form>
  );
}

/** O que a pergunta em inglês quer, para quem não a vê todo dia. */
function Hint({ question: { text, secret } }: { question: RepoQuestion }): ReactNode {
  const github = text.includes("github.com");
  return (
    <small>
      {/\(yes\/no/i.test(text) ? "É a primeira conexão deste servidor com esse endereço."
        : /passphrase/i.test(text) ? "É a senha da chave SSH deste servidor."
        : !secret ? `Seu usuário${github ? " do GitHub" : ""}.`
        : github ? <>Como no terminal, o GitHub pede um token no lugar da senha da conta. <a href={TOKEN_PAGE} target="_blank" rel="noreferrer">Criar um token</a></>
        : "A senha ou o token do repositório."}
      {secret && isUnsafe && <span className="terminal-warning"><Icon name="issues" />Este painel está sem https: o que você digitar passa aberto pela rede.</span>}
    </small>
  );
}

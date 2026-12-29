import { randomUUID } from "node:crypto";
import path from "node:path";
import type { RepoProblem, RepoSync, SyncStep } from "../../shared/link.ts";
import type { AnswerStore } from "./AnswerStore.ts";
import { managerOf, scriptsOf } from "./packages.ts";
import { openPrompter, type Ask } from "./prompter.ts";
import { explain } from "./remote.ts";
import { run, type RunResult } from "./run.ts";

export const LOCAL_MS = 20_000;
export const TRANSFER_MS = 15 * 60_000;
/** Quanto uma pergunta espera a pessoa. */
const QUESTION_MS = 5 * 60_000;
const SCRIPT_MS = 20 * 60_000;

/** Sem perguntas, a não ser pelo `openPrompter`, e em inglês, que é o que o `explain` entende. */
const QUIET_ENV = { GIT_TERMINAL_PROMPT: "0", GCM_INTERACTIVE: "never", GIT_ASKPASS: "", SSH_ASKPASS: "", SSH_ASKPASS_REQUIRE: "never", LC_ALL: "C", LANGUAGE: "C" };
/** Confirmações, como a de um endereço novo no SSH: valem uma vez só. */
const CONFIRM = /\(yes\/no/i;

export interface Reply {
  value: string;
  remember: boolean;
}

export type AddStep = (title: string, command: string) => SyncStep;
type OnOutput = (output: string) => void;

/**
 * Roda comandos em etapas, à vista da pessoa, como em um terminal. Se o Git ou o SSH perguntar
 * algo, a pergunta aparece para ela. Serve para sincronizar um projeto e para criar um.
 */
export abstract class StepRunner {
  protected readonly answers: AnswerStore;
  protected readonly onChange: () => void;
  protected sync: RepoSync | undefined;
  /** Entrega a resposta da pergunta que está na tela. */
  private reply: ((reply: Reply | undefined) => void) | undefined;
  private gaveUp = false;
  /** O que a pessoa digitou, para nunca aparecer na saída de um comando. */
  private readonly secrets = new Set<string>();
  /** Uma coisa de cada vez: dois comandos do Git na mesma pasta brigariam. */
  private queue: Promise<unknown> = Promise.resolve();

  constructor(answers: AnswerStore, onChange: () => void) {
    this.answers = answers;
    this.onChange = onChange;
  }

  /** Onde os comandos do Git rodam. */
  protected abstract get folder(): string;
  /** O endereço do repositório, sem senha: é a ele que as respostas pertencem. */
  protected abstract get address(): string;
  /** O trabalho terminou, bem ou mal, e a pessoa ainda não sabe. */
  protected abstract settle(sync: RepoSync): Promise<void>;
  /** O que dizer de um comando do projeto que falhou. */
  protected abstract scriptProblem(command: string): string;

  get syncing(): boolean {
    return this.sync !== undefined && this.sync.finishedAt === undefined;
  }

  /** Responde à pergunta que está na tela. Sem `reply`, desiste dela. */
  answer(id: string | undefined, reply?: Reply): string | undefined {
    if (!this.reply || (id !== undefined && id !== this.sync?.question?.id)) return "Esta pergunta não está mais esperando resposta.";
    this.reply(reply);
    return undefined;
  }

  /** Volta na hora: o andamento aparece no `sync`. */
  protected begin(sync: RepoSync, work: (sync: RepoSync) => Promise<void>): void {
    this.sync = sync;
    this.gaveUp = false;
    void this.enqueue(async () => {
      try {
        await work(sync);
      } catch (e) {
        sync.problem = e instanceof StepFailure ? e.problem : { kind: "other", text: (e as Error).message };
      }
      await this.settle(sync);
      if (sync.problem?.kind === "auth" && this.gaveUp) sync.problem = { kind: "auth", text: "A pergunta ficou sem resposta, então o comando parou. Nada mudou no servidor." };
      for (const step of sync.steps) if (step.status === "waiting") step.status = "skipped";
      sync.finishedAt = Date.now();
      this.onChange();
    });
  }

  /** Mostra cada pergunta à pessoa e espera. Depois que ela desiste, as seguintes nem aparecem. */
  protected asker(sync: RepoSync): (question: string) => Promise<Reply | undefined> {
    return (text) => new Promise((resolve) => {
      if (this.gaveUp) return resolve(undefined);
      const timer = setTimeout(() => this.reply?.(undefined), QUESTION_MS);
      this.reply = (reply) => {
        clearTimeout(timer);
        this.reply = undefined;
        sync.question = undefined;
        this.gaveUp = !reply;
        this.onChange();
        resolve(reply);
      };
      // Na dúvida, esconde: só o usuário e uma confirmação podem aparecer.
      sync.question = { id: randomUUID(), text: text.trim(), secret: !/^username/i.test(text) && !CONFIRM.test(text) };
      this.onChange();
    });
  }

  protected async step(step: SyncStep, work: (onOutput: OnOutput) => Promise<RunResult>): Promise<void> {
    step.status = "running";
    this.onChange();
    const { ok, output } = await work((text) => {
      step.output = this.hideSecrets(text);
      this.onChange();
    });
    step.output = this.hideSecrets(output);
    step.status = ok ? "done" : "failed";
    this.onChange();
    if (ok) return;
    throw new StepFailure(step.command.startsWith("git ") ? explain(output, this.folder) : { kind: "other", text: this.scriptProblem(step.command) });
  }

  /** Mostra desde já as etapas de instalar e compilar cada pasta, e devolve o que as executa. */
  protected scriptSteps(add: AddStep, root: string, packages: string[], { install, build }: { install: boolean; build: boolean }): Array<() => Promise<void>> {
    const place = (folder: string) => (packages.length > 1 ? ` em ${path.relative(root, folder) || "."}` : "");
    const steps: Array<() => Promise<void>> = [];
    for (const folder of install ? packages : []) {
      const command = `${managerOf(folder, root)} install`;
      const step = add(`Instalar as dependências${place(folder)}`, command);
      // Com NODE_ENV=production, o que o build usa ficaria de fora.
      steps.push(() => this.step(step, (onOutput) => run(command, undefined, { cwd: folder, timeoutMs: SCRIPT_MS, env: { NODE_ENV: undefined }, onOutput })));
    }
    for (const folder of build ? packages.filter((f) => scriptsOf(f).build !== undefined) : []) {
      const command = `${managerOf(folder, root)} run build`;
      const step = add(`Compilar${place(folder)}`, command);
      steps.push(() => this.step(step, (onOutput) => run(command, undefined, { cwd: folder, timeoutMs: SCRIPT_MS, onOutput })));
    }
    return steps;
  }

  /**
   * Um comando que fala com o repositório remoto. Vale o que o Git desta máquina já sabe usar, como
   * as chaves SSH. Se ele perguntar algo, serve uma resposta guardada ou, com `ask`, a da pessoa.
   */
  protected async gitOnline(args: string[], timeoutMs: number, ask?: (question: string) => Promise<Reply | undefined>, onOutput?: OnOutput): Promise<RunResult> {
    if (!ask && this.answers.isEmpty) return this.git(args, timeoutMs, { onOutput });
    const url = this.address;
    const known = new Set<string>();
    const given = new Map<string, Reply>();
    const answer: Ask = async (question) => {
      // Perguntar de novo quer dizer que a resposta não serviu.
      const saved = known.has(question) || given.has(question) ? undefined : this.answers.find(url, question);
      if (saved !== undefined) known.add(question);
      const reply = saved === undefined ? await ask?.(question) : undefined;
      if (reply) given.set(question, reply);
      const value = saved ?? reply?.value;
      if (value && !/^username/i.test(question) && !CONFIRM.test(question)) this.secrets.add(value);
      return value;
    };
    const prompter = await openPrompter(answer);
    const result = await this.git(args, timeoutMs, { onOutput, env: prompter.env }).finally(prompter.close);
    if (result.ok) {
      const lasting = [...given].filter(([question]) => !CONFIRM.test(question));
      if (lasting.length) this.answers.set(url, Object.fromEntries(lasting.map(([question, { value }]) => [question, value])), lasting.some(([, { remember }]) => remember));
      return result;
    }
    if (!known.size || explain(result.output, this.folder).kind !== "auth") return result;
    this.answers.forget(url, [...known]);
    // O que estava guardado não vale mais: começa de novo, agora perguntando.
    return ask && !given.size ? this.gitOnline(args, timeoutMs, ask, onOutput) : result;
  }

  protected git(args: string[], timeoutMs = LOCAL_MS, more: { onOutput?: OnOutput; env?: Record<string, string>; cwd?: string } = {}): Promise<RunResult> {
    return run("git", args, { cwd: more.cwd ?? this.folder, timeoutMs, onOutput: more.onOutput, env: { ...QUIET_ENV, ...more.env } });
  }

  protected enqueue<T>(work: () => Promise<T>): Promise<T> {
    const result = this.queue.then(work);
    this.queue = result.catch(() => {});
    return result;
  }

  private hideSecrets(text: string): string {
    return [...this.secrets].reduce((clean, secret) => clean.replaceAll(secret, "•••"), text);
  }
}

export class StepFailure extends Error {
  readonly problem: RepoProblem;
  constructor(problem: RepoProblem) {
    super(problem.text);
    this.problem = problem;
  }
}

export const failure = (text: string): StepFailure => new StepFailure({ kind: "other", text });

export const adder = (sync: RepoSync): AddStep => (title, command) => {
  const step: SyncStep = { title, command, status: "waiting", output: "" };
  sync.steps.push(step);
  return step;
};

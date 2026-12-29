import fs from "node:fs";
import { JsonFile } from "../../storage/JsonFile.ts";
import { paths } from "../../storage/paths.ts";

/** As respostas de um repositório, pela pergunta exata que o Git ou o SSH fez. */
type Answers = Record<string, string>;

/** O que a pessoa já respondeu, para não perguntar de novo. Só vai para o arquivo se ela pedir. */
export class AnswerStore {
  private readonly file = new JsonFile(paths.git);
  private readonly memory = new Map<string, Answers>();
  /** As respostas de outro repositório que não serviram neste. Continuam valendo lá. */
  private readonly refused = new Map<string, Set<string>>();
  /** Muda quando chega uma resposta, que pode servir também para os outros. */
  version = 0;

  /** A deste repositório ou, sem uma, a de outro: a mesma pergunta costuma ter a mesma resposta. */
  find(url: string, question: string): string | undefined {
    const all = { ...this.saved() };
    for (const [other, answers] of this.memory) all[other] = { ...all[other], ...answers };
    const known = all[url]?.[question] ?? (this.refused.get(url)?.has(question) ? undefined : Object.values(all).find((answers) => typeof answers[question] === "string")?.[question]);
    return typeof known === "string" ? known : undefined;
  }

  /** Há alguma resposta que valha a pena oferecer. */
  get isEmpty(): boolean {
    return !this.memory.size && !Object.keys(this.saved()).length;
  }

  isSaved(url: string): boolean {
    return url in this.saved();
  }

  set(url: string, answers: Answers, save: boolean): void {
    this.memory.set(url, { ...this.memory.get(url), ...answers });
    this.refused.clear();
    this.version++;
    if (!save) return;
    const saved = this.saved();
    this.file.write({ ...saved, [url]: { ...saved[url], ...answers } });
  }

  /** Estas respostas não serviram: as deste repositório são apagadas, e as que vieram de outro não são mais usadas aqui. */
  refuse(url: string, questions: string[]): void {
    this.forget(url, questions);
    this.refused.set(url, new Set([...(this.refused.get(url) ?? []), ...questions]));
  }

  /** Sem `questions`, todas as respostas deste repositório. */
  forget(url: string, questions?: string[]): void {
    const clean = (all: Record<string, Answers>): Record<string, Answers> => {
      const kept = Object.entries(all).map(([other, answers]) => {
        if (other !== url) return [other, answers] as const;
        if (!questions) return [other, {}] as const;
        return [other, Object.fromEntries(Object.entries(answers).filter(([question]) => !questions.includes(question)))] as const;
      });
      return Object.fromEntries(kept.filter(([, answers]) => Object.keys(answers).length));
    };
    const memory = clean(Object.fromEntries(this.memory));
    this.memory.clear();
    for (const [other, answers] of Object.entries(memory)) this.memory.set(other, answers);
    const old = this.saved();
    const saved = clean(old);
    if (JSON.stringify(old) === JSON.stringify(saved)) return;
    if (Object.keys(saved).length) this.file.write(saved);
    else fs.rmSync(paths.git, { force: true });
  }

  private saved(): Record<string, Answers> {
    try {
      return (this.file.read() as Record<string, Answers> | undefined) ?? {};
    } catch {
      return {}; // Um arquivo estragado não pode parar o resto: a pessoa responde de novo.
    }
  }
}

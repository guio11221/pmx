import fs from "node:fs";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import type { DaemonClient } from "../../cli/DaemonClient.ts";
import { parseName } from "../../config/names.ts";
import { ProjectRepository } from "../../config/ProjectRepository.ts";
import type { LinkProject, LinkSetup, ProjectRequest } from "../../shared/link.ts";
import { paths } from "../../storage/paths.ts";
import { assertRemovable } from "../files/protect.ts";
import type { AnswerStore } from "../git/AnswerStore.ts";
import { Setup } from "./Setup.ts";

/** No Windows, a pasta de um programa que acabou de sair ainda fica presa por um instante. */
const RELEASE_MS = 300;

/** Cria e remove projetos inteiros. Só existe com a permissão do terminal, que quem chama confere. */
export class Projects {
  private readonly client: DaemonClient;
  private readonly answers: AnswerStore;
  private readonly onProgress: () => void;
  private current: Setup | undefined;

  constructor(client: DaemonClient, answers: AnswerStore, onProgress: () => void) {
    this.client = client;
    this.answers = answers;
    this.onProgress = onProgress;
  }

  get setup(): LinkSetup | undefined {
    return this.current?.view();
  }

  list(): LinkProject[] {
    try {
      return new ProjectRepository(paths.config).list().map(({ name, path }) => ({ name, folder: path }));
    } catch {
      return []; // Uma configuração quebrada já aparece em outro lugar, e não pode parar o envio.
    }
  }

  /** Devolve os erros, como as outras ações. */
  async handle(request: ProjectRequest): Promise<string[]> {
    switch (request.type) {
      case "clone": {
        if (this.current?.syncing) return ["Este servidor já está criando outro projeto. Espere ele terminar."];
        const setup = new Setup(this.client, this.answers, this.onProgress, request);
        this.current = setup;
        setup.clone();
        return [];
      }
      case "install": return errorsOf(this.find(request.id).install(request));
      case "answer": return errorsOf(this.current ? this.current.answer(request.id, { value: request.value, remember: request.remember }) : GONE);
      case "cancel": return errorsOf(this.current ? this.current.answer(undefined) : GONE);
      case "close":
        if (this.find(request.id).syncing) return ["O projeto ainda está sendo criado."];
        this.current = undefined;
        return [];
      case "remove": return this.remove(parseName(request.project), request.folder);
    }
  }

  private find(id: string): Setup {
    if (this.current?.view().id !== id) throw new Error(GONE);
    return this.current;
  }

  private async remove(name: string, folder: string | undefined): Promise<string[]> {
    const projects = new ProjectRepository(paths.config).list();
    const project = projects.find((p) => p.name === name);
    if (!project) return [`O projeto ${name} não está mais neste servidor.`];
    // Nos comandos, um número é o id de um app, e seria ele o removido.
    if (/^\d+$/.test(name)) return ["O nome deste projeto é só um número, que o PMX confunde com o id de um app. Remova os apps dele no servidor."];
    if (folder !== undefined) {
      // A pessoa confirmou uma pasta: se ela não é mais a do projeto, não é esta que ela quer apagar.
      if (path.relative(folder, project.path) !== "") return ["A pasta deste projeto mudou. Recarregue a página e tente de novo."];
      const others = projects.filter((p) => p !== project).flatMap((p) => [p.path, ...[...p.apps.values()].map((app) => path.resolve(p.path, app.cwd ?? "."))]);
      // Antes de parar qualquer coisa. Se já não existe, não há o que apagar.
      if (fs.existsSync(folder)) assertRemovable(folder, others);
    }
    const reply = await this.client.requestIfRunning({ method: "delete", cwd: paths.home, targets: [name] });
    if (!reply) return ["O PMX não está rodando nesta máquina."];
    if (reply.errors.length || folder === undefined) return reply.errors;
    await sleep(RELEASE_MS);
    try {
      await fs.promises.rm(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
      return [];
    } catch (e) {
      return [`O projeto saiu do PMX, mas a pasta não pôde ser apagada inteira: ${(e as Error).message}`];
    }
  }
}

const GONE = "Esta criação não está mais aberta no servidor. Comece de novo: o que já foi baixado é aproveitado.";
const errorsOf = (problem: string | undefined): string[] => (problem ? [problem] : []);

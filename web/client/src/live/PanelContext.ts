import { createContext, useContext } from "react";
import type { LinkAction, RepoRequest } from "@pmx/link.ts";
import type { IssueInfo, LogTarget, MachineInfo, UserInfo } from "@web/api.ts";
import type { AskDatabase } from "@/lib/databases.ts";
import type { AskFile } from "@/lib/files.ts";
import type { AskProject } from "@/lib/projects.ts";
import type { PlacedRepo } from "@/lib/repos.ts";
import { targetId } from "@/lib/target.ts";
import type { Live, RunResult } from "./useLive.ts";

export type InspectorTab = "summary" | "logs" | "processes" | "settings";

export interface Question {
  title: string;
  text: string;
  /** O que o botão faz. */
  button: string;
}

/** O que quase toda tela usa. O log fica de fora, porque muda a todo instante. */
/** A pessoa fechou o pedido da senha. */
export const LOCKED = "Confirme sua senha para continuar.";

export interface PanelState {
  user: UserInfo;
  machines: MachineInfo[];
  /** Problemas em aberto. */
  issues: IssueInfo[];
  /** Muda quando os problemas mudam no servidor. */
  issuesVersion: number;
  /** Ação em andamento, por app. */
  busy: ReadonlyMap<string, string>;
  act: (machineId: string, method: LinkAction, keys: string[]) => void;
  run: Live["run"];
  manage: Live["manage"];
  /** Um pedido sobre o repositório de um projeto. */
  askRepo: (repo: PlacedRepo, request: RepoRequest) => Promise<RunResult>;
  askFile: AskFile;
  askProject: AskProject;
  askDatabase: AskDatabase;
  /** Abre a janela que cria um projeto. Sem a máquina, a pessoa escolhe. */
  openNewProject: (machineId?: string) => void;
  /** Abre a janela que compara e sincroniza um projeto com o GitHub. Com `branches`, já na troca de ramo. */
  openSync: (repo: PlacedRepo, branches?: boolean) => void;
  /** Fica com uma atualização que deu problema. */
  dismissRelease: (id: string) => void;
  /** Abre um terminal no servidor e vai até ele. Com um lugar, na pasta deste app ou nesta pasta. `command` já começa rodando. */
  openTerminal: (machineId: string, place?: { key?: string; folder?: string; command?: string }) => void;
  /** Abre a janela que conecta um servidor novo. */
  openConnect: () => void;
  /** Muda quando alguém faz algo por esta página. */
  activityVersion: number;
  /** Abre um app ao lado da tela. */
  inspect: (target: LogTarget, tab?: InspectorTab) => void;
  /** Pergunta antes de algo que não tem volta. */
  confirm: (question: Question) => Promise<boolean>;
  /** Diz que algo deu certo. */
  notify: (message: string) => void;
  /** Mostra uma falha à pessoa. */
  fail: (message: string) => void;
}

export const PanelContext = createContext<PanelState | undefined>(undefined);

export function usePanel(): PanelState {
  const state = useContext(PanelContext);
  if (!state) throw new Error("usePanel só funciona dentro do Panel");
  return state;
}

export const issuesOf = (issues: IssueInfo[], target: LogTarget): IssueInfo[] => issues.filter((i) => targetId(i) === targetId(target));

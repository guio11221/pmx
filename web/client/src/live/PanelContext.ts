import { createContext, useContext } from "react";
import type { LinkAction } from "@pmx/link.ts";
import type { IssueInfo, LogTarget, MachineInfo, UserInfo } from "@web/api.ts";
import { targetId } from "@/lib/target.ts";
import type { Live } from "./useLive.ts";

export type InspectorTab = "summary" | "logs" | "processes" | "settings";

export interface Question {
  title: string;
  text: string;
  /** O que o botão faz. */
  button: string;
}

/** O que quase toda tela usa. O log fica de fora, porque muda a todo instante. */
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
  /** Muda quando alguém faz algo por esta página. */
  activityVersion: number;
  /** Abre um app ao lado da tela. */
  inspect: (target: LogTarget, tab?: InspectorTab) => void;
  /** Leva à tela Logs com estes apps. */
  showLogs: (targets: LogTarget[]) => void;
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

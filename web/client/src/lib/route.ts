import { useSyncExternalStore } from "react";
import type { LogTarget } from "@web/api.ts";
import { splitKey } from "./format.ts";

export const GLOBAL_PAGES = ["servers", "overview", "apps", "issues", "logs", "events", "databases", "files", "terminal", "alerts", "team"] as const;
export const APP_PAGES = ["dashboard", "issues", "logs", "actions", "processes", "settings", "events"] as const;
export const PROJECT_PAGES = ["dashboard", "logs", "env"] as const;
export type GlobalPage = (typeof GLOBAL_PAGES)[number];
export type AppPage = (typeof APP_PAGES)[number];
export type ProjectPage = (typeof PROJECT_PAGES)[number];

/** O que está aberto fica no endereço, então dá para guardar o link e usar o botão voltar. */
export type Route =
  | { page: Exclude<GlobalPage, "files" | "databases"> | "account" }
  /** Com os dois, um banco. */
  | { page: "databases"; machineId?: string; id?: string }
  /** `folder`: o caminho inteiro. Vazio, a pasta do usuário. `at`: a linha e a coluna, como `12:5`. */
  | { page: "files"; machineId?: string; folder?: string; file?: string; at?: string }
  | { page: "issue" | "server"; id: string }
  /** Um projeto de um servidor. O de mesmo nome em outro servidor é outro projeto. Sem `project`, é um link antigo, só com o nome. */
  | { page: "project"; machineId: string; project?: string; tab: ProjectPage }
  | { page: "app"; machineId: string; key: string; tab: AppPage };

export const appPath = (machineId: string, key: string, tab: AppPage = "dashboard"): string => `#/app/${machineId}/${key}/${tab}`;
export const projectPath = (machineId: string, project: string, tab: ProjectPage = "dashboard"): string => `#/project/${machineId}/${project}${tab === "dashboard" ? "" : `/${tab}`}`;
export const serverPath = (id: string): string => `#/server/${id}`;
export const filesPath = (machineId: string, folder: string, file?: string, at?: { line: number; column?: number }): string => `#/files/${machineId}/${encodeURIComponent(folder)}${file === undefined ? "" : `/${encodeURIComponent(file)}${at ? `/${at.line}${at.column ? `:${at.column}` : ""}` : ""}`}`;
export const databasePath = (machineId: string, id: string): string => `#/databases/${machineId}/${id}`;
export const issuePath = (id: string): string => `#/issue/${id}`;

/** Onde ver o log destes apps: na página do app, na do projeto ou, se são de vários projetos ou servidores, na tela Logs. */
export function logsPath(targets: LogTarget[]): string {
  const [first] = targets;
  if (first && targets.length === 1) return appPath(first.machineId, first.key, "logs");
  const together = first && targets.every((t) => t.machineId === first.machineId && splitKey(t.key).project === splitKey(first.key).project);
  return together ? projectPath(first.machineId, splitKey(first.key).project, "logs") : "#/logs";
}

/** Um endereço digitado errado não pode derrubar a página. */
function decode(part: string | undefined): string | undefined {
  try {
    return part && decodeURIComponent(part);
  } catch {
    return undefined;
  }
}

export function useRoute(): Route {
  const hash = useSyncExternalStore(
    (notify) => {
      addEventListener("hashchange", notify);
      return () => removeEventListener("hashchange", notify);
    },
    () => location.hash,
  );
  const [, page, id, project, name, tab] = hash.split("/");
  if (page === "app" && id && project && name) return { page, machineId: id, key: `${project}/${name}`, tab: APP_PAGES.find((t) => t === tab) ?? "dashboard" };
  if ((page === "issue" || page === "server") && id) return { page, id };
  if (page === "project" && id) return { page, machineId: id, project: project || undefined, tab: PROJECT_PAGES.find((t) => t === name) ?? "dashboard" };
  if (page === "account") return { page };
  if (page === "databases") return { page, machineId: id || undefined, id: project || undefined };
  if (page === "files") return { page, machineId: id || undefined, folder: decode(project), file: decode(name), at: tab || undefined };
  return { page: GLOBAL_PAGES.find((p) => p === page) ?? "servers" };
}

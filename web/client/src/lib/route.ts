import { useSyncExternalStore } from "react";
import type { LogTarget } from "@web/api.ts";
import { splitKey } from "./format.ts";

export const GLOBAL_PAGES = ["servers", "overview", "apps", "issues", "logs", "events", "terminal", "alerts"] as const;
export const APP_PAGES = ["dashboard", "issues", "logs", "actions", "processes", "settings", "events"] as const;
export const PROJECT_PAGES = ["dashboard", "logs"] as const;
export type GlobalPage = (typeof GLOBAL_PAGES)[number];
export type AppPage = (typeof APP_PAGES)[number];
export type ProjectPage = (typeof PROJECT_PAGES)[number];

/** O que está aberto fica no endereço, então dá para guardar o link e usar o botão voltar. */
export type Route =
  | { page: GlobalPage | "account" }
  | { page: "issue" | "server"; id: string }
  | { page: "project"; project: string; tab: ProjectPage }
  | { page: "app"; machineId: string; key: string; tab: AppPage };

export const appPath = (machineId: string, key: string, tab: AppPage = "dashboard"): string => `#/app/${machineId}/${key}/${tab}`;
export const projectPath = (project: string, tab: ProjectPage = "dashboard"): string => `#/project/${project}${tab === "dashboard" ? "" : `/${tab}`}`;
export const serverPath = (id: string): string => `#/server/${id}`;
export const issuePath = (id: string): string => `#/issue/${id}`;

/** Onde ver o log destes apps: na página do app, na do projeto ou, se são de vários, na tela Logs. */
export function logsPath(targets: LogTarget[]): string {
  const [first] = targets;
  if (first && targets.length === 1) return appPath(first.machineId, first.key, "logs");
  const projects = new Set(targets.map((t) => splitKey(t.key).project));
  return projects.size === 1 ? projectPath([...projects][0]!, "logs") : "#/logs";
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
  if (page === "project" && id) return { page, project: id, tab: PROJECT_PAGES.find((t) => t === project) ?? "dashboard" };
  if (page === "account") return { page };
  return { page: GLOBAL_PAGES.find((p) => p === page) ?? "servers" };
}

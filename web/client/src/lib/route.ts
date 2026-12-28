import { useSyncExternalStore } from "react";

export const GLOBAL_PAGES = ["servers", "overview", "apps", "issues", "logs", "events", "alerts"] as const;
export const APP_PAGES = ["dashboard", "issues", "logs", "actions", "processes", "settings", "events"] as const;
export type GlobalPage = (typeof GLOBAL_PAGES)[number];
export type AppPage = (typeof APP_PAGES)[number];

/** O que está aberto fica no endereço, então dá para guardar o link e usar o botão voltar. */
export type Route =
  | { page: GlobalPage | "account" }
  | { page: "issue" | "server"; id: string }
  | { page: "project"; project: string }
  | { page: "app"; machineId: string; key: string; tab: AppPage };

export const appPath = (machineId: string, key: string, tab: AppPage = "dashboard"): string => `#/app/${machineId}/${key}/${tab}`;
export const projectPath = (project: string): string => `#/project/${project}`;
export const serverPath = (id: string): string => `#/server/${id}`;
export const issuePath = (id: string): string => `#/issue/${id}`;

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
  if (page === "project" && id) return { page, project: id };
  if (page === "account") return { page };
  return { page: GLOBAL_PAGES.find((p) => p === page) ?? "servers" };
}

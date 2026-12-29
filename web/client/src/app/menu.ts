import type { IconName } from "@/components/Icon.tsx";
import type { GlobalPage } from "@/lib/route.ts";

interface MenuItem {
  page: GlobalPage;
  icon: IconName;
  label: string;
}

/** Primeiro o que se acompanha, depois o que se investiga e, no fim, o que se opera e configura. */
export const MENU_GROUPS: Array<{ title?: string; items: MenuItem[] }> = [
  { items: [
    { page: "servers", icon: "servers", label: "Processos" },
    { page: "overview", icon: "overview", label: "Visão geral" },
    { page: "apps", icon: "apps", label: "Apps" },
  ] },
  { title: "Investigar", items: [
    { page: "issues", icon: "issues", label: "Problemas" },
    { page: "logs", icon: "logs", label: "Logs" },
    { page: "events", icon: "events", label: "Eventos" },
  ] },
  { title: "Operar", items: [
    { page: "databases", icon: "database", label: "Bancos de dados" },
    { page: "files", icon: "folder", label: "Arquivos" },
    { page: "terminal", icon: "terminal", label: "Terminal" },
    { page: "alerts", icon: "alerts", label: "Avisos" },
  ] },
];

export const MENU: MenuItem[] = MENU_GROUPS.flatMap((group) => group.items);

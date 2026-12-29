import type { IconName } from "@/components/Icon.tsx";
import type { GlobalPage } from "@/lib/route.ts";

/** Primeiro o que se acompanha, depois o que se investiga e, no fim, o que se opera e configura. */
export const MENU: Array<{ page: GlobalPage; icon: IconName; label: string }> = [
  { page: "servers", icon: "servers", label: "Processos" },
  { page: "overview", icon: "overview", label: "Visão geral" },
  { page: "apps", icon: "apps", label: "Apps" },
  { page: "issues", icon: "issues", label: "Problemas" },
  { page: "logs", icon: "logs", label: "Logs" },
  { page: "events", icon: "events", label: "Eventos" },
  { page: "databases", icon: "database", label: "Bancos de dados" },
  { page: "files", icon: "folder", label: "Arquivos" },
  { page: "terminal", icon: "terminal", label: "Terminal" },
  { page: "alerts", icon: "alerts", label: "Avisos" },
];

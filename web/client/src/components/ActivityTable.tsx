import type { ReactNode } from "react";
import type { ActivityInfo, LogTarget } from "@web/api.ts";
import { clock, dayName, shortKey } from "@/lib/format.ts";
import { appPath } from "@/lib/route.ts";
import { useApi } from "@/lib/useApi.ts";
import { usePanel } from "@/live/PanelContext.ts";
import { Waiting } from "./Panel.tsx";
import { Table } from "./Table.tsx";

const ACTIONS: Record<string, string> = {
  start: "iniciou", stop: "parou", restart: "reiniciou", action: "executou a ação", profile: "coletou um perfil", settings: "mudou as configurações",
  reset: "zerou os reinícios", "kill-process": "encerrou um processo", "clear-logs": "limpou os logs", "delete-log": "apagou o arquivo de log", "set-log-limits": "mudou quanto guardar dos logs",
  terminal: "abriu um terminal",
  "file-write": "gravou o arquivo", "file-create-folder": "criou a pasta", "file-rename": "renomeou", "file-move": "moveu", "file-copy": "duplicou", "file-git-commit": "fez o commit", "file-git-discard": "descartou as mudanças de", "file-delete": "apagou", "file-download": "baixou o arquivo", "file-upload": "enviou o arquivo",
  "database-backup": "fez um backup do banco", "database-restore": "restaurou o banco", "database-cancel": "interrompeu o banco", "database-delete-backup": "apagou um backup", "database-schedule": "mudou o backup automático", "database-end-connection": "encerrou uma consulta",
  sync: "sincronizou o projeto", switch: "trocou de ramo", "project-clone": "baixou o projeto", "project-install": "criou o projeto", "project-remove": "removeu o projeto", undo: "voltou à versão anterior", forget: "apagou a senha guardada do repositório",
};
const PROFILES: Record<string, string> = { cpu: "CPU", memory: "memória" };

/** Quem fez o quê pelo painel. Com `target`, só sobre ele. */
export function ActivityTable({ target }: { target?: LogTarget }): ReactNode {
  const { machines, activityVersion } = usePanel();
  const { data, problem } = useApi<ActivityInfo[]>(`/api/activity${target ? `?${new URLSearchParams({ machineId: target.machineId, key: target.key })}` : ""}`, activityVersion);
  if (!data) return <Waiting problem={problem} />;
  return (
    <Table groups={data.map((a) => dayName(a.at))} titles={["Hora", "Quem", "O quê", ...(target ? [] : ["App", "Servidor"]), "Detalhe"]} empty="Ninguém fez nada pelo painel ainda." rows={data.map((a) => [
      <time className="muted">{clock(a.at)}</time>, a.user, ACTIONS[a.action] ?? a.action,
      ...(target ? [] : [a.key ? <a href={appPath(a.machineId, a.key)}>{shortKey(a.key)}</a> : "–", machines.find((m) => m.id === a.machineId)?.name ?? ""]),
      <>{a.action === "profile" ? PROFILES[a.detail ?? ""] : a.detail}{a.problem && <span className="bad"> não deu certo: {a.problem}</span>}</>,
    ])} />
  );
}

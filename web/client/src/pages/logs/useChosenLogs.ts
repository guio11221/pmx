import { useEffect } from "react";
import { MAX_LOGS, type LogTarget, type MachineInfo } from "@web/api.ts";
import { splitKey } from "@/lib/format.ts";
import { useSaved } from "@/lib/saved.ts";
import { placedApps, targetOf } from "@/lib/target.ts";

const NONE: LogTarget[] = [];
/** `null`: a pessoa ainda não escolheu nada. Uma lista vazia já é uma escolha. */
const isChoice = (value: unknown): value is LogTarget[] | null =>
  value === null || (Array.isArray(value) && value.every((t) => typeof t?.machineId === "string" && typeof t.key === "string"));

/** Os apps escolhidos na tela Logs, lembrados entre visitas. */
export function useChosenLogs(): { chosen: LogTarget[]; choose: (targets: LogTarget[]) => void; useDefaults: (machines: MachineInfo[] | undefined) => void } {
  const [saved, save] = useSaved<LogTarget[] | null>("pmx-logs", null, isChoice);
  return { chosen: saved ?? NONE, choose: save, useDefaults };

  /** Tira o que não existe mais. Sem sobrar nada, mostra o primeiro projeto. */
  function useDefaults(machines: MachineInfo[] | undefined): void {
    useEffect(() => {
      if (!machines) return;
      const kept = saved?.filter((t) => machines.some((m) => m.id === t.machineId && (!m.apps.length || m.apps.some((a) => a.key === t.key))));
      if (saved && kept && kept.length === saved.length) return;
      if (kept?.length) return save(kept);
      const all = placedApps(machines.filter((m) => m.online)).map(targetOf);
      if (!all.length) return;
      const { project } = splitKey(all[0]!.key);
      save(all.filter((t) => splitKey(t.key).project === project).slice(0, MAX_LOGS));
    }, [machines]);
  }
}

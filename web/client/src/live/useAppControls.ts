import type { LinkManage } from "@pmx/link.ts";
import type { Level } from "@web/access.ts";
import type { MenuItem } from "@/components/Menu.tsx";
import { canDo } from "@/lib/access.ts";
import { isActive } from "@/lib/appStatus.ts";
import { plural, splitKey } from "@/lib/format.ts";
import { siteOf } from "@/lib/repos.ts";
import { appPath, filesPath } from "@/lib/route.ts";
import { targetId, targetOf, type PlacedApp } from "@/lib/target.ts";
import { usePanel } from "./PanelContext.ts";

/** O que dá para fazer com um ou mais apps, com a confirmação do que não tem volta. */
export interface AppControls {
  start: (apps: PlacedApp[]) => void;
  restart: (apps: PlacedApp[]) => void;
  stop: (apps: PlacedApp[]) => void;
  clearLogs: (apps: PlacedApp[]) => void;
  resetRestarts: (app: PlacedApp) => void;
  killProcess: (app: PlacedApp, pid: number, name: string) => void;
  menu: (app: PlacedApp) => Array<MenuItem | false | undefined>;
}

const nameOf = ({ app }: PlacedApp) => splitKey(app.key).name;
const describe = (apps: PlacedApp[]) => (apps.length === 1 ? nameOf(apps[0]!) : plural(apps.length, "app", "apps"));

export function useAppControls(): AppControls {
  const { act, manage, confirm, notify, fail, inspect, openSync, openTerminal, busy } = usePanel();

  const actAll = (method: "start" | "stop" | "restart", apps: PlacedApp[]) => {
    for (const [machineId, own] of Map.groupBy(apps, (a) => a.machine.id)) act(machineId, method, own.map((a) => a.app.key));
  };
  const manageAll = async (apps: PlacedApp[], request: LinkManage, done: string) => {
    const results = await Promise.all(apps.map(async (a) => (await manage(a.machine.id, a.app.key, request)).errors.map((e) => `${a.app.key}: ${e}`)));
    const errors = results.flat();
    if (errors.length) fail(errors.join("\n"));
    else notify(done);
  };

  // De vários escolhidos, vale para os que a pessoa pode.
  const allowed = (level: Level, apps: PlacedApp[]) => apps.filter(({ machine, app }) => canDo(machine, level, app.key));

  const controls: AppControls = {
    start: (apps) => actAll("start", allowed("operate", apps).filter((a) => !a.app.off && !isActive(a.app))),
    restart: (apps) => actAll("restart", allowed("operate", apps).filter((a) => !a.app.off)),
    stop: async (all) => {
      const apps = allowed("operate", all).filter((a) => isActive(a.app));
      if (apps.length > 1 && !(await confirm({ title: `Parar ${describe(apps)}?`, text: apps.map((a) => `${a.app.key} em ${a.machine.name}`).join("\n"), button: "Parar" }))) return;
      actAll("stop", apps);
    },
    clearLogs: async (all) => {
      const apps = allowed("manage", all);
      const ok = await confirm({ title: `Limpar os logs de ${describe(apps)}?`, text: "Apaga o que está nos arquivos do servidor, inclusive as cópias antigas. Não dá para desfazer.", button: "Limpar logs" });
      if (ok) await manageAll(apps, { type: "clear-logs" }, `Logs limpos: ${describe(apps)}`);
    },
    resetRestarts: (app) => void manageAll([app], { type: "reset" }, `Contagem de reinícios zerada: ${nameOf(app)}`),
    killProcess: async (app, pid, name) => {
      const ok = await confirm({ title: `Encerrar ${name} (${pid})?`, text: "Se for o processo principal, o PMX trata como uma queda do app e segue o reinício automático dele.", button: "Encerrar" });
      if (ok) await manageAll([app], { type: "kill-process", pid }, `Processo ${pid} encerrado`);
    },
    menu: (placed) => {
      const { machine, app } = placed;
      const target = targetOf(placed);
      const blocked = app.off || busy.has(targetId(target));
      const repo = machine.repos.find((r) => r.apps.includes(app.key));
      const old = blocked || !app.settings;
      const [operates, manages] = [canDo(machine, "operate", app.key), canDo(machine, "manage", app.key)];
      return [
        operates && !isActive(app) && { label: "Iniciar", icon: "start", disabled: blocked, onSelect: () => controls.start([placed]) },
        operates && isActive(app) && { label: "Reiniciar", icon: "restart", disabled: blocked, onSelect: () => controls.restart([placed]) },
        operates && isActive(app) && { label: "Parar", icon: "stop", disabled: blocked, onSelect: () => controls.stop([placed]) },
        { label: "Ver logs", icon: "logs", onSelect: () => inspect(target, "logs") },
        { label: "Ver processos", icon: "cpu", onSelect: () => inspect(target, "processes") },
        manages && { label: "Configurar", icon: "settings", onSelect: () => inspect(target, "settings") },
        repo && { label: `Sincronizar com o ${siteOf(repo)}`, icon: "sync", onSelect: () => openSync({ machine, repo }) },
        machine.terminal?.enabled && machine.terminal.files && app.cwd !== undefined && { label: "Ver os arquivos", icon: "folder", onSelect: () => { location.hash = filesPath(machine.id, app.cwd!); } },
        machine.terminal?.enabled && { label: "Abrir terminal na pasta", icon: "terminal", onSelect: () => openTerminal(machine.id, { key: app.key }) },
        { label: "Abrir a página do app", icon: "overview", onSelect: () => { location.hash = appPath(machine.id, app.key); } },
        manages && { label: "Zerar reinícios", icon: "check", disabled: old || !app.restarts, onSelect: () => controls.resetRestarts(placed) },
        manages && { label: "Limpar logs", icon: "trash", danger: true, disabled: old, onSelect: () => controls.clearLogs([placed]) },
      ];
    },
  };
  return controls;
}

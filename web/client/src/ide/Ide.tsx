import { Suspense, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { TERMINAL_LOCKED } from "@web/api.ts";
import type { IdeState } from "@web/ide.ts";
import { UnlockDialog } from "@/components/UnlockDialog.tsx";
import { useNotices } from "@/components/useNotices.tsx";
import type { AskFile } from "@/lib/files.ts";
import { splitPath } from "@/lib/files.ts";
import { filesPath, openPage, useRoute } from "@/lib/route.ts";
import { LOCKED, PanelContext, type PanelState } from "@/live/PanelContext.ts";
import { Workspace } from "@/pages/files/Workspace.tsx";
import { bridge } from "./bridge.ts";
import { Start } from "./Start.tsx";

/** A janela da IDE: um projeto de um servidor ou, sem um, como abrir. */
export function Ide(): ReactNode {
  const [state, setState] = useState<IdeState>();
  useEffect(() => {
    bridge.onState(setState);
    void bridge.state().then(setState);
  }, []);
  if (!state) return null;
  return state.kind === "start" ? <Start {...state} /> : <Project {...state} />;
}

/** O que só existe no painel. A área de trabalho da IDE não mostra nada que chegue aqui. */
const onlyInPanel = (): never => {
  throw new Error("Isto só existe no painel.");
};

function Project({ panel, user, machine, folder, connection }: IdeState & { kind: "project" }): ReactNode {
  const route = useRoute();
  const { view, confirm, notify, fail } = useNotices();
  const [unlock, setUnlock] = useState<{ done: (unlocked: boolean) => void }>();
  const unlocking = useRef<Promise<boolean>>(undefined);
  const name = splitPath(folder).name || folder;
  useEffect(() => {
    document.title = `${name} · ${machine.name}`;
    if (route.page !== "files" || route.machineId !== machine.id) openPage(filesPath(machine.id, folder), true);
  }, []);

  const askFile = useCallback(async (_machineId, request) => {
    while (true) {
      const { errors: [error], output } = await bridge.files(request);
      if (!error) return output === undefined ? undefined : JSON.parse(output);
      if (error !== TERMINAL_LOCKED) throw new Error(error);
      // Vários pedidos ao mesmo tempo esperam a mesma senha.
      unlocking.current ??= new Promise((resolve) => setUnlock({ done: (unlocked) => { unlocking.current = undefined; setUnlock(undefined); resolve(unlocked); } }));
      if (!(await unlocking.current)) throw new Error(LOCKED);
    }
  }, []) as AskFile;
  const state = useMemo((): PanelState => ({
    user, machines: [machine], issues: [], issuesVersion: 0, busy: new Map(), activityVersion: 0, askFile, confirm, notify, fail,
    act: onlyInPanel, run: onlyInPanel, manage: onlyInPanel, askRepo: onlyInPanel, askProject: onlyInPanel, askDatabase: onlyInPanel, openNewProject: onlyInPanel,
    openSync: onlyInPanel, dismissRelease: onlyInPanel, openTerminal: onlyInPanel, openConnect: onlyInPanel, inspect: onlyInPanel,
  }), [user, machine, askFile, confirm, notify, fail]);

  const open = route.page === "files" && route.folder !== undefined ? route : { folder, file: undefined, at: undefined };
  const trouble = connection === "ended" ? "O acesso ao painel terminou. O que falta salvar continua aqui: clique em Abrir na IDE, no painel, para voltar."
    : connection === "retrying" ? "Sem conexão com o painel. Tentando de novo…"
    : !machine.online ? `${machine.name} está desconectado do painel.` : undefined;
  return (
    <PanelContext value={state}>
      <div className="shell">
        <div className="stage">
          <main>
            <Suspense><Workspace machine={machine} folder={open.folder!} file={open.file} at={open.at} standalone /></Suspense>
          </main>
        </div>
        {trouble && (
          <div className="ide-trouble" role="status">
            <p>{trouble}</p>
            {connection === "ended" && <button type="button" onClick={() => bridge.openInPanel({ panel, machineId: machine.id, machineName: machine.name, folder })}>Abrir o painel</button>}
          </div>
        )}
        {view}
        {unlock && <UnlockDialog onDone={unlock.done} unsafe={isUnsafe(panel)} unlock={async (fields) => {
          const problem = await bridge.unlock(fields);
          if (problem) throw new Error(problem);
        }} />}
      </div>
    </PanelContext>
  );
}

function isUnsafe(panel: string): boolean {
  const { protocol, hostname } = new URL(panel);
  return protocol === "http:" && !["localhost", "127.0.0.1"].includes(hostname);
}

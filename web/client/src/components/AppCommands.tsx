import { useState, type ReactNode } from "react";
import { canDo } from "@/lib/access.ts";
import { targetId, targetOf, type PlacedApp } from "@/lib/target.ts";
import { usePanel } from "@/live/PanelContext.ts";
import { Dialog } from "./Dialog.tsx";

/** Um botão para cada ação que o app registrou. A resposta dele abre em uma janela. */
export function AppCommands({ machine, app }: PlacedApp): ReactNode {
  const { run, busy } = usePanel();
  const [running, setRunning] = useState<string>();
  const [answer, setAnswer] = useState<{ name: string; errors: string[]; output?: string }>();
  const start = async (name: string) => {
    setRunning(name);
    const result = await run(machine.id, app.key, { type: "action", name });
    setRunning(undefined);
    setAnswer({ name, ...result });
  };
  const allowed = canDo(machine, "operate", app.key);
  const disabled = !allowed || running !== undefined || busy.has(targetId(targetOf({ machine, app })));
  return (
    <div className="buttons">
      {app.inside?.actions.map((name) => <button key={name} type="button" className="run-button" title={allowed ? undefined : "Seu acesso a este projeto é só para ver"} disabled={disabled} onClick={() => void start(name)}>{running === name ? "Executando…" : name}</button>)}
      {answer && (
        <Dialog title={answer.name} onClose={() => setAnswer(undefined)}>
          {answer.errors.length ? <p className="problem">{answer.errors.join("\n")}</p>
            : answer.output ? <pre className="output">{answer.output}</pre> : <p>Pronto. A ação não devolveu nenhum texto.</p>}
        </Dialog>
      )}
    </div>
  );
}

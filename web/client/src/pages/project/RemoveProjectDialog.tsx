import { useState, type ReactNode } from "react";
import type { MachineInfo } from "@web/api.ts";
import { Dialog } from "@/components/Dialog.tsx";
import { plural } from "@/lib/format.ts";
import { whyNoProjects } from "@/lib/projects.ts";
import { siteOf } from "@/lib/repos.ts";
import { openPage } from "@/lib/route.ts";
import { isInProject } from "@/lib/target.ts";
import { usePanel } from "@/live/PanelContext.ts";
import { Check } from "@/pages/sync/SyncDialog.tsx";

/** Tira um projeto do PMX. Apagar a pasta não tem volta, então é uma escolha à parte e pede o nome dele. */
export function RemoveProjectDialog({ machine, project, onClose }: { machine: MachineInfo; project: string; onClose: () => void }): ReactNode {
  const { askProject, notify } = usePanel();
  const [wipe, setWipe] = useState(false);
  const [typed, setTyped] = useState("");
  const [problem, setProblem] = useState("");
  const [removing, setRemoving] = useState(false);
  const reason = whyNoProjects(machine);
  const folder = machine.projects.find((p) => p.name === project)?.folder;
  const repo = machine.repos.find((r) => r.apps.some((key) => isInProject(key, project)));
  const apps = machine.apps.filter((a) => isInProject(a.key, project)).length;
  const remove = async () => {
    setRemoving(true);
    setProblem("");
    try {
      await askProject(machine.id, { type: "remove", project, folder: wipe ? folder : undefined });
      notify(`Projeto removido: ${project}`);
      openPage("/projects");
      onClose();
    } catch (e) {
      setProblem((e as Error).message);
      setRemoving(false);
    }
  };
  const lost = repo && [repo.ahead > 0 && `${plural(repo.ahead, "commit", "commits")} que não ${repo.ahead === 1 ? "foi enviado" : "foram enviados"} ao ${siteOf(repo)}`, repo.changed > 0 && plural(repo.changed, "arquivo alterado e sem commit", "arquivos alterados e sem commit")].filter(Boolean).join(" e ");
  return (
    <Dialog title={`Remover ${project}`} onClose={onClose}>
      {reason ? <><p className="question">{reason.text}</p>{reason.command && <p><code>{reason.command}</code></p>}</> : (
        <form className="sync" onSubmit={(e) => { e.preventDefault(); void remove(); }}>
          <p>{apps === 1 ? "O app dele para" : `Os ${apps} apps dele param`} e o projeto sai do PMX em {machine.name}. O banco de dados não é tocado.</p>
          {folder && <div className="sync-options"><Check label="Apagar também a pasta do projeto" hint={<>{folder}<br />Vai junto tudo o que estiver nela, como o .env e os arquivos enviados. Não há como desfazer.</>} checked={wipe} onChange={setWipe} /></div>}
          {wipe && lost && <p className="problem">A pasta tem {lost}, que se perderiam.</p>}
          {wipe && <label className="field"><span>Para confirmar, digite {project}</span><input type="text" autoComplete="off" autoCapitalize="none" spellCheck={false} value={typed} onChange={(e) => setTyped(e.target.value)} /></label>}
          {problem && <p className="problem" role="alert">{problem}</p>}
          <div className="buttons dialog-buttons">
            <button type="button" onClick={onClose}>Cancelar</button>
            <button type="submit" className="danger solid" disabled={removing || (wipe && typed.trim() !== project)}>{removing ? "Removendo…" : wipe ? "Remover e apagar a pasta" : "Remover do PMX"}</button>
          </div>
        </form>
      )}
    </Dialog>
  );
}

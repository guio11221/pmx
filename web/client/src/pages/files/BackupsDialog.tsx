import { useEffect, useState, type ReactNode } from "react";
import type { FileBackup } from "@pmx/link.ts";
import { Dialog } from "@/components/Dialog.tsx";
import { Waiting } from "@/components/Panel.tsx";
import { bytes } from "@/lib/files.ts";
import { ago, dateTime } from "@/lib/format.ts";
import { usePanel } from "@/live/PanelContext.ts";

/** O que o arquivo tinha antes de cada mudança feita pelo painel. Escolher uma só a traz para a tela: nada muda até salvar. */
export function BackupsDialog({ machineId, path, onPick, onClose }: { machineId: string; path: string; onPick: (content: string) => void; onClose: () => void }): ReactNode {
  const { askFile } = usePanel();
  const [backups, setBackups] = useState<FileBackup[]>();
  const [problem, setProblem] = useState<string>();
  const fail = (e: Error) => setProblem(e.message);
  useEffect(() => {
    askFile<FileBackup[]>(machineId, { type: "backups", path }).then(setBackups, fail);
  }, [askFile, machineId, path]);
  const pick = (at: number) => askFile<string>(machineId, { type: "read-backup", path, at }).then((content) => { onPick(content); onClose(); }, fail);
  return (
    <Dialog title="Versões anteriores" onClose={onClose}>
      <p className="question">O painel guarda no servidor as 10 últimas, sempre que alguém salva por aqui. Ao abrir uma, nada muda até você salvar.</p>
      {!backups || problem ? <Waiting problem={problem} /> : !backups.length ? <Waiting problem="Este arquivo ainda não foi mudado pelo painel." /> : (
        <ul className="file-versions">
          {backups.map(({ at, bytes: size }) => <li key={at}><span>{dateTime(at)}<small>{ago(at)}, {bytes(size)}</small></span><button type="button" onClick={() => void pick(at)}>Abrir</button></li>)}
        </ul>
      )}
    </Dialog>
  );
}

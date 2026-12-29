import { useState, type FormEvent, type ReactNode } from "react";
import { MAX_KEPT_BACKUPS, type DatabaseBackup, type LinkDatabase } from "@pmx/link.ts";
import type { MachineInfo } from "@web/api.ts";
import { Dialog } from "@/components/Dialog.tsx";
import { Menu } from "@/components/Menu.tsx";
import { Empty, Panel, Section } from "@/components/Panel.tsx";
import { Table } from "@/components/Table.tsx";
import { BACKUP_KINDS, backupName } from "@/lib/databases.ts";
import { bytes, downloadFile, joinPath } from "@/lib/files.ts";
import { dateTime, dayName, duration, plural, shortKey } from "@/lib/format.ts";
import { usePanel } from "@/live/PanelContext.ts";
import { Check } from "@/pages/sync/SyncDialog.tsx";

/** O horário e as cópias de um banco. */
export function BackupsTab({ machine, db, used }: { machine: MachineInfo; db: LinkDatabase; used: boolean }): ReactNode {
  const { askDatabase, askFile, confirm, fail, notify } = usePanel();
  const [moving, setMoving] = useState<string>();
  const [restoring, setRestoring] = useState<DatabaseBackup>();
  const download = async ({ file, at }: DatabaseBackup) => {
    setMoving("Baixando…");
    try {
      await downloadFile(askFile, machine.id, joinPath(db.folder, file), (share) => setMoving(`Baixando, ${Math.round(share * 100)}%`), backupName(db.name, at));
    } catch (e) {
      fail((e as Error).message);
    }
    setMoving(undefined);
  };
  const remove = async ({ file, at }: DatabaseBackup) => {
    if (!(await confirm({ title: "Apagar este backup?", text: `É o de ${dateTime(at)}. Não há como desfazer.`, button: "Apagar" }))) return;
    await askDatabase(machine.id, { type: "delete-backup", id: db.id, file }).then(() => notify("Backup apagado"), (e: Error) => fail(e.message));
  };
  const total = db.backups.reduce((sum, b) => sum + b.bytes, 0);
  return (
    <>
      {used && <Schedule key={JSON.stringify(db.schedule)} machine={machine} db={db} />}
      <Panel title="Cópias guardadas" amount={db.backups.length ? `${plural(db.backups.length, "cópia", "cópias")}, ${bytes(total)}` : undefined} tools={<span className="muted">{moving ?? "Ficam neste servidor. Baixe uma de vez em quando para outro lugar."}</span>} flush>
        {!db.backups.length ? <Empty>Nenhuma cópia ainda. Use <b>Fazer backup agora</b> ou escolha um horário.</Empty> : (
          <Table groups={db.backups.map((b) => dayName(b.at))} titles={["Quando", "Idade", "Tipo", "Tamanho", ""]} empty="" rows={db.backups.map((b) => [
            dateTime(b.at), duration(machine.now - b.at), BACKUP_KINDS[b.kind], bytes(b.bytes),
            <Menu label={`Ações do backup de ${dateTime(b.at)}`} items={[
              { label: "Baixar", icon: "download", disabled: moving !== undefined, onSelect: () => void download(b) },
              used && { label: "Restaurar", icon: "restart", disabled: db.job !== undefined, onSelect: () => setRestoring(b) },
              { label: "Apagar", icon: "trash", danger: true, disabled: db.job !== undefined, onSelect: () => void remove(b) },
            ]} />,
          ])} />
        )}
      </Panel>
      {restoring && <RestoreDialog machine={machine} db={db} backup={restoring} onClose={() => setRestoring(undefined)} />}
    </>
  );
}

function Schedule({ machine, db: { id, schedule } }: { machine: MachineInfo; db: LinkDatabase }): ReactNode {
  const { askDatabase, fail, notify } = usePanel();
  const [on, setOn] = useState(schedule !== undefined);
  const [time, setTime] = useState(schedule?.time ?? "03:00");
  const [keep, setKeep] = useState(schedule?.keep ?? 7);
  const [saving, setSaving] = useState(false);
  const changed = on !== (schedule !== undefined) || (on && (time !== schedule!.time || keep !== schedule!.keep));
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setSaving(true);
    await askDatabase(machine.id, { type: "schedule", id, schedule: on ? { time, keep } : undefined }).then(() => notify(on ? `Backup todo dia às ${time}` : "Backup automático desligado"), (e: Error) => fail(e.message));
    setSaving(false);
  };
  return (
    <form onSubmit={submit}>
      <Section title="Backup automático" note="No relógio do servidor. Se ele estiver desligado na hora, é feito quando voltar. Se falhar, o PMX tenta mais duas vezes e avisa.">
        <div className="settings">
          <label className="setting switch"><span><b>Todo dia</b><small>Os apps continuam funcionando durante o backup</small></span><input type="checkbox" role="switch" checked={on} onChange={(e) => setOn(e.target.checked)} /></label>
          <label className="setting"><span><b>Horário</b><small>De madrugada costuma ter menos uso</small></span><input type="time" required disabled={!on} value={time} onChange={(e) => setTime(e.target.value)} /></label>
          <label className="setting"><span><b>Guardar os últimos</b><small>Os mais antigos são apagados sozinhos. Os manuais, não</small></span><span className="with-unit"><input type="number" min={1} max={MAX_KEPT_BACKUPS} required disabled={!on} value={keep || ""} onChange={(e) => setKeep(Number(e.target.value))} />backups</span></label>
        </div>
        <button type="submit" className="primary" disabled={!changed || saving}>Salvar</button>
      </Section>
    </form>
  );
}

/** Troca todos os dados, então mostra o que vai acontecer e pede o nome do banco. */
function RestoreDialog({ machine, db, backup, onClose }: { machine: MachineInfo; db: LinkDatabase; backup: DatabaseBackup; onClose: () => void }): ReactNode {
  const { askDatabase } = usePanel();
  const running = machine.apps.filter((app) => db.apps.includes(app.key) && app.status === "online").map((app) => shortKey(app.key));
  const [stopApps, setStopApps] = useState(true);
  const [typed, setTyped] = useState("");
  const [problem, setProblem] = useState("");
  const [sending, setSending] = useState(false);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setSending(true);
    setProblem("");
    try {
      await askDatabase(machine.id, { type: "restore", id: db.id, file: backup.file, stopApps });
      onClose();
    } catch (e) {
      setProblem((e as Error).message);
      setSending(false);
    }
  };
  return (
    <Dialog title={`Restaurar ${db.name}`} onClose={onClose}>
      <form className="sync" onSubmit={submit}>
        <p>O banco volta a ser o de <b>{dateTime(backup.at)}</b>, de {duration(machine.now - backup.at)} atrás. Tudo o que foi gravado depois disso sai dele.</p>
        <p>Antes, o PMX guarda uma cópia do que há agora, para dar para voltar. Se algo falhar no meio, o banco continua como está.</p>
        {running.length > 0 && <div className="sync-options"><Check label={`Parar antes ${plural(running.length, "app", "apps")}: ${running.join(", ")}`} hint={stopApps ? "Eles voltam sozinhos no fim. Ficam fora do ar durante a restauração." : "Com eles rodando, o que for gravado durante a restauração pode se perder, e ela pode falhar."} checked={stopApps} onChange={setStopApps} /></div>}
        <label className="field"><span>Para confirmar, digite {db.name}</span><input type="text" autoComplete="off" autoCapitalize="none" spellCheck={false} value={typed} onChange={(e) => setTyped(e.target.value)} /></label>
        {problem && <p className="problem" role="alert">{problem}</p>}
        <div className="buttons dialog-buttons">
          <button type="button" onClick={onClose}>Cancelar</button>
          <button type="submit" className="danger solid" disabled={sending || typed.trim() !== db.name}>Restaurar</button>
        </div>
      </form>
    </Dialog>
  );
}

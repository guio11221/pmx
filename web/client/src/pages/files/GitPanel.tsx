import { useState, type KeyboardEvent, type ReactNode } from "react";
import type { GitFile, GitStatus } from "@pmx/link.ts";
import type { MachineInfo } from "@web/api.ts";
import { Icon } from "@/components/Icon.tsx";
import { Menu } from "@/components/Menu.tsx";
import { Waiting } from "@/components/Panel.tsx";
import { drafts, joinPath, splitPath } from "@/lib/files.ts";
import { iconOf, kindOf } from "@/lib/fileKinds.ts";
import { plural } from "@/lib/format.ts";
import { fileId } from "@/lib/openFiles.ts";
import { siteOf } from "@/lib/repos.ts";
import { usePanel } from "@/live/PanelContext.ts";

const STATES: Record<GitFile["state"], { letter: string; label: string }> = {
  changed: { letter: "M", label: "Mudou" }, new: { letter: "N", label: "Novo" }, deleted: { letter: "A", label: "Apagado" }, conflict: { letter: "!", label: "Em conflito" },
};
/** O mesmo limite do servidor. */
const MAX_FILES = 300;

interface Props {
  machine: MachineInfo;
  status?: GitStatus;
  problem?: string;
  onReload: () => void;
  onOpen: (path: string) => void;
  /** Algo mudou nos arquivos ou no repositório. `paths`: os que voltaram ao último commit. */
  onChanged: (paths: string[]) => void;
}

/** O que mudou desde o último commit, e o commit do que a pessoa escolher. */
export function GitPanel({ machine, status, problem, onReload, onOpen, onChanged }: Props): ReactNode {
  const { askFile, askRepo, confirm, notify, fail, openSync, openTerminal } = usePanel();
  /** Os que ficam de fora do commit. O que mudar depois já entra marcado. */
  const [left, setLeft] = useState<ReadonlySet<string>>(new Set());
  const [message, setMessage] = useState("");
  const [working, setWorking] = useState(false);
  const { root, files = [] } = status ?? {};
  const fullPath = (name: string) => joinPath(root!, root!.includes("\\") ? name.replaceAll("/", "\\") : name);
  const chosen = files.filter((f) => !left.has(f.path));
  const repo = machine.repos.find((r) => r.root === root);
  const conflicts = files.filter((f) => f.state === "conflict").length;
  const unsaved = chosen.filter((f) => drafts.has(fileId(machine.id, fullPath(f.path))));

  const mark = (names: string[], on: boolean) => {
    const next = new Set(left);
    for (const name of names) if (on) next.delete(name); else next.add(name);
    setLeft(next);
  };
  const work = async (doing: () => Promise<void>) => {
    setWorking(true);
    await doing().catch((e: Error) => fail(e.message));
    setWorking(false);
  };
  const commit = async () => {
    if (!message.trim() || !chosen.length || working || conflicts || chosen.length > MAX_FILES) return;
    if (unsaved.length && !(await confirm({ title: "Fazer o commit sem o que falta salvar?", text: `Falta salvar: ${unsaved.map((f) => f.path).join(", ")}. O commit leva o que está no servidor.`, button: "Fazer o commit assim" }))) return;
    await work(async () => {
      await askFile(machine.id, { type: "git-commit", path: root!, files: chosen.map((f) => f.path), message });
      setMessage("");
      setLeft(new Set());
      notify(`Commit feito com ${plural(chosen.length, "arquivo", "arquivos")}`);
      onChanged([]);
      // Para o painel já saber que há algo para enviar.
      if (repo) void askRepo({ machine, repo }, { type: "check" });
    });
  };
  const discard = async (list: GitFile[]) => {
    const [only] = list;
    const fresh = list.filter((f) => f.state === "new").length;
    const effect = fresh === list.length ? (fresh === 1 ? "Ele é novo, então será apagado." : "Eles são novos, então serão apagados.") : `${fresh ? "Os que são novos serão apagados, e os outros voltam" : list.length === 1 ? "Ele volta" : "Eles voltam"} ao último commit.`;
    if (!(await confirm({ title: list.length === 1 ? `Descartar as mudanças de ${splitPath(fullPath(only!.path)).name}?` : `Descartar as mudanças de ${plural(list.length, "arquivo", "arquivos")}?`, text: `${effect} O que você digitou e não salvou também se perde. Até 2 MB, o texto de antes fica em Versões anteriores.`, button: "Descartar" }))) return;
    await work(async () => {
      await askFile(machine.id, { type: "git-discard", path: root!, files: list.map((f) => f.path) });
      notify("Mudanças descartadas");
      onChanged(list.map((f) => fullPath(f.path)));
    });
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== "Enter" || !(event.ctrlKey || event.metaKey)) return;
    event.preventDefault();
    void commit();
  };

  const head = (
    <header className="side-head">
      <b>Mudanças</b>
      <button type="button" className="icon-button" aria-label="Atualizar" title="Atualizar" onClick={onReload}><Icon name="restart" /></button>
      {files.length > 0 && <Menu label="Mais ações do Git" items={[
        { label: chosen.length ? "Desmarcar todos" : "Marcar todos", icon: "check", onSelect: () => mark(files.map((f) => f.path), !chosen.length) },
        { label: "Descartar os marcados", icon: "trash", danger: true, disabled: !chosen.length || conflicts > 0 || working || chosen.length > MAX_FILES, onSelect: () => void discard(chosen) },
      ]} />}
    </header>
  );
  if (!status || !root) {
    return <div className="git-panel">{head}{status ? <div className="side-note"><p>Esta pasta não tem um repositório do Git.</p></div> : problem ? <div className="side-note"><p className="bad">{problem}</p></div> : <Waiting />}</div>;
  }
  return (
    <div className="git-panel">
      {head}
      <div className="git-branch">
        <p><Icon name="git" /><b>{status.branch === "(detached)" ? "Fora de um ramo" : status.branch}</b>{status.behind > 0 && <small title="Commits que faltam baixar">↓ {status.behind}</small>}{status.ahead > 0 && <small title="Commits que faltam enviar">↑ {status.ahead}</small>}</p>
        {(status.ahead > 0 || status.behind > 0) && (repo
          ? <button type="button" onClick={() => openSync({ machine, repo })}><Icon name="sync" />Sincronizar com o {siteOf(repo)}</button>
          : status.ahead > 0 && <button type="button" onClick={() => openTerminal(machine.id, { folder: root, command: "git push" })}><Icon name="terminal" />Enviar pelo terminal</button>)}
      </div>
      {problem && <p className="side-note bad">{problem}</p>}
      {files.length > 0 && (
        <div className="git-commit">
          <textarea rows={3} maxLength={5000} placeholder="O que mudou, e por quê" aria-label="Mensagem do commit" value={message} onChange={(e) => setMessage(e.target.value)} onKeyDown={onKeyDown} />
          <button type="button" className="primary" disabled={!message.trim() || !chosen.length || working || conflicts > 0 || chosen.length > MAX_FILES} title="Ctrl Enter" onClick={() => void commit()}>{working ? "Um momento…" : chosen.length ? `Fazer commit de ${plural(chosen.length, "arquivo", "arquivos")}` : "Marque os arquivos"}</button>
          {conflicts > 0 && <small className="bad">Há arquivos em conflito. Resolva pelo terminal antes do commit.</small>}
          {chosen.length > MAX_FILES && <small className="bad">São mais de {MAX_FILES} arquivos. Marque menos, ou faça pelo terminal.</small>}
        </div>
      )}
      {!files.length ? <p className="side-note">Tudo igual ao último commit.</p> : (
        <ul className="git-files" aria-label="Arquivos mudados">
          {files.map((file) => {
            const { folder, name } = splitPath(fullPath(file.path));
            const { letter, label } = STATES[file.state];
            const place = file.path.slice(0, -name.length - 1);
            return (
              <li key={file.path} data-state={file.state}>
                <input type="checkbox" aria-label={`${file.path} no commit`} checked={!left.has(file.path)} onChange={(e) => mark([file.path], e.target.checked)} />
                <button type="button" className="git-file" disabled={file.state === "deleted"} title={`${file.path} (${label.toLowerCase()})`} onClick={() => onOpen(joinPath(folder, name))}>
                  <span className="file-icon" data-kind={kindOf(name)}><Icon name={iconOf(name)} /></span><span>{name}</span>{place && <small>{place}</small>}
                </button>
                {file.state !== "conflict" && <button type="button" className="icon-button" disabled={working} aria-label={`Descartar as mudanças de ${name}`} title="Descartar as mudanças" onClick={() => void discard([file])}><Icon name="restart" /></button>}
                <abbr title={label}>{letter}</abbr>
              </li>
            );
          })}
        </ul>
      )}
      {status.cut && <p className="side-note">Há mais arquivos mudados. Aparecem os primeiros {files.length}.</p>}
    </div>
  );
}

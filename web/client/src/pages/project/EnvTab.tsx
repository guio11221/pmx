import { useEffect, useRef, useState, type ReactNode } from "react";
import type { FileContent, FileList } from "@pmx/link.ts";
import type { MachineInfo } from "@web/api.ts";
import { Icon } from "@/components/Icon.tsx";
import { Empty, Panel, Waiting } from "@/components/Panel.tsx";
import { isActive } from "@/lib/appStatus.ts";
import { isEnvName, isSecret, isVar, parseEnv, writeEnv, type EnvPart, type EnvVar } from "@/lib/env.ts";
import { appFolders, drafts, fromEditor, joinPath, toEditor, whyNoFiles } from "@/lib/files.ts";
import { plural, shortKey } from "@/lib/format.ts";
import { filesPath } from "@/lib/route.ts";
import { isInProject } from "@/lib/target.ts";
import { usePanel } from "@/live/PanelContext.ts";
import { BackupsDialog } from "@/pages/files/BackupsDialog.tsx";
import { NoAccess } from "@/pages/files/NoAccess.tsx";

/** Os .env do projeto, em cada pasta onde um app dele roda. */
export function EnvTab({ project }: { project: string }): ReactNode {
  const { machines } = usePanel();
  const places = machines.flatMap((machine): Array<{ machine: MachineInfo; folder?: string; apps: string[] }> => {
    const own = { ...machine, apps: machine.apps.filter((a) => isInProject(a.key, project)) };
    if (!own.apps.length) return [];
    return whyNoFiles(machine) ? [{ machine, apps: [] }] : appFolders(own).map(({ path, apps }) => ({ machine, folder: path, apps }));
  });
  return places.map(({ machine, folder, apps }) => (
    <Panel key={`${machine.id} ${folder}`} title={machine.name} amount={folder} flush>
      {folder === undefined ? <NoAccess machine={machine} /> : <EnvFolder machine={machine} folder={folder} apps={apps} />}
    </Panel>
  ));
}

const isEnvFile = (name: string): boolean => /^\.env($|\.)/.test(name);
/** O exemplo não é lido pelos apps, então fica por último. */
const byUse = (a: string, b: string) => Number(/example|sample/.test(a)) - Number(/example|sample/.test(b)) || a.localeCompare(b);

function EnvFolder({ machine, folder, apps }: { machine: MachineInfo; folder: string; apps: string[] }): ReactNode {
  const { askFile, fail } = usePanel();
  const [names, setNames] = useState<string[]>();
  const [problem, setProblem] = useState<string>();
  const [chosen, setChosen] = useState<string>();
  const [version, setVersion] = useState(0);
  useEffect(() => {
    askFile<FileList>(machine.id, { type: "list", path: folder })
      .then(({ entries }) => { setNames(entries.filter((e) => e.kind === "file" && isEnvFile(e.name)).map((e) => e.name).sort(byUse)); setProblem(undefined); }, (e: Error) => setProblem(e.message));
  }, [askFile, machine.id, folder, version]);
  const reload = () => setVersion((n) => n + 1);
  if (!names) return problem ? <Empty><p>{problem}</p><button type="button" onClick={reload}>Tentar de novo</button></Empty> : <Waiting />;
  const create = () => void askFile(machine.id, { type: "write", path: joinPath(folder, ".env"), content: "" }).then(reload, (e: Error) => fail(e.message));
  if (!names.length) return <Empty><p>Não há um arquivo .env nesta pasta.</p><button type="button" onClick={create}>Criar .env</button></Empty>;
  const name = chosen && names.includes(chosen) ? chosen : names[0]!;
  return (
    <>
      {names.length > 1 && <div className="env-files"><div className="segmented">{names.map((n) => <button key={n} type="button" aria-pressed={n === name} onClick={() => setChosen(n)}>{n}</button>)}</div></div>}
      <EnvEditor key={name} machine={machine} folder={folder} name={name} apps={apps} />
    </>
  );
}

function EnvEditor({ machine, folder, name, apps }: { machine: MachineInfo; folder: string; name: string; apps: string[] }): ReactNode {
  const { askFile, act, notify } = usePanel();
  const path = joinPath(folder, name);
  const id = `${machine.id} ${path}`;
  const [file, setFile] = useState<FileContent>();
  const [parts, setParts] = useState<EnvPart[]>([]);
  const [shown, setShown] = useState<ReadonlySet<number>>(new Set());
  const [problem, setProblem] = useState<string>();
  const [restart, setRestart] = useState(true);
  const [saving, setSaving] = useState(false);
  const [choosing, setChoosing] = useState(false);
  const nextId = useRef(1_000_000);

  const load = () => {
    setProblem(undefined);
    askFile<FileContent>(machine.id, { type: "read", path }).then((read) => {
      const draft = drafts.get(id);
      if (draft && draft.version !== read.version) setProblem("O arquivo mudou no servidor depois que você começou a editar. Salvar agora troca o que está lá pelo que está na tela.");
      setFile(read);
      setParts(parseEnv(draft ? fromEditor(draft.text, read.content) : read.content));
    }, (e: Error) => setProblem(e.message));
  };
  useEffect(load, [askFile, machine.id, path]);

  if (!file) return problem ? <Empty><p>{problem}</p><button type="button" onClick={load}>Tentar de novo</button></Empty> : <Waiting />;
  const vars = parts.filter(isVar);
  const running = machine.apps.filter((a) => apps.includes(a.key) && isActive(a)).map((a) => a.key);
  const { content, wrong } = build(parts);
  const changed = content !== file.content;
  const change = (next: EnvPart[]) => {
    setParts(next);
    const text = build(next).content;
    if (text === file.content) drafts.delete(id);
    else if (text !== undefined) drafts.set(id, { text: toEditor(text), version: file.version });
  };
  const edit = (target: EnvVar, more: Partial<EnvVar>) => change(parts.map((p) => (p === target ? { ...target, ...more } : p)));
  const add = () => {
    const added = nextId.current++;
    setShown((old) => new Set([...old, added]));
    change([...parts, { id: added, name: "", value: "" }]);
  };
  const discard = () => { drafts.delete(id); setShown(new Set()); load(); };
  const save = async () => {
    if (content === undefined) return;
    setSaving(true);
    setProblem(undefined);
    try {
      const { version } = await askFile<{ version: string }>(machine.id, { type: "write", path, content, version: file.version });
      drafts.delete(id);
      setFile({ content, version });
      setParts(parseEnv(content));
      setShown(new Set());
      notify(`${name} salvo`);
      if (restart && running.length) act(machine.id, "restart", running);
    } catch (e) {
      setProblem((e as Error).message);
    }
    setSaving(false);
  };
  return (
    <form className="env" onSubmit={(e) => { e.preventDefault(); void save(); }}>
      {vars.length > 0 && (
        <ul>
          {vars.map((v) => {
            const hidden = isSecret(v.name) && !shown.has(v.id);
            return (
              <li key={v.id} data-changed={!v.old || v.old.name !== v.name || v.old.value !== v.value || undefined}>
                <input type="text" value={v.name} placeholder="NOME" aria-label="Nome" spellCheck={false} autoCapitalize="none" autoComplete="off" autoFocus={!v.old && !v.name} aria-invalid={v.name !== "" && !isEnvName(v.name)} onChange={(e) => edit(v, { name: e.target.value.trim() })} />
                {hidden
                  // Escondido, não dá para editar: a pessoa mudaria algo sem ver.
                  ? <button type="button" className="env-hidden" title="Mostrar o valor" aria-label={`Mostrar o valor de ${v.name}`} onClick={() => setShown(new Set([...shown, v.id]))}>{v.value ? "••••••••••••" : "vazio"}<Icon name="eye" /></button>
                  : <textarea rows={Math.min(8, v.value.split("\n").length)} value={v.value} placeholder="vazio" aria-label={`Valor de ${v.name}`} spellCheck={false} autoCapitalize="none" autoComplete="off" onChange={(e) => edit(v, { value: e.target.value })} />}
                <button type="button" className="icon-button" aria-label={`Remover ${v.name}`} title="Remover" onClick={() => change(parts.filter((p) => p !== v))}><Icon name="trash" /></button>
              </li>
            );
          })}
        </ul>
      )}
      {!vars.length && <Empty>Nenhuma variável neste arquivo.</Empty>}
      {problem && <p className="problem" role="alert">{problem}</p>}
      <footer>
        <button type="button" onClick={add}><Icon name="plus" />Adicionar variável</button>
        <button type="button" onClick={() => setChoosing(true)}><Icon name="events" />Versões anteriores</button>
        <a href={filesPath(machine.id, folder, name)}>Editar como texto</a>
        <span className="env-save">
          {wrong && <small className="bad">{wrong}</small>}
          {changed && running.length > 0 && <label title={running.map(shortKey).join(", ")}><input type="checkbox" checked={restart} onChange={(e) => setRestart(e.target.checked)} />Reiniciar {plural(running.length, "app", "apps")}</label>}
          {changed && <button type="button" onClick={discard}>Descartar</button>}
          <button type="submit" className="primary" disabled={!changed || wrong !== undefined || saving}>{saving ? "Salvando…" : "Salvar"}</button>
        </span>
      </footer>
      {changed && <p className="muted env-note">Os apps só leem o arquivo ao iniciar. Se a variável é usada no build, como as NEXT_PUBLIC_ e VITE_, compile o projeto de novo.</p>}
      {choosing && <BackupsDialog machineId={machine.id} path={path} onPick={(old) => change(parseEnv(old))} onClose={() => setChoosing(false)} />}
    </form>
  );
}

/** O texto do arquivo, ou o que falta corrigir. */
function build(parts: EnvPart[]): { content?: string; wrong?: string } {
  const bad = parts.filter(isVar).find((v) => !isEnvName(v.name) && v.old?.name !== v.name);
  if (bad) return { wrong: bad.name ? `O nome ${bad.name} não é válido. Use letras, números e _` : "Falta o nome de uma variável." };
  try {
    return { content: writeEnv(parts) };
  } catch (e) {
    return { wrong: (e as Error).message };
  }
}

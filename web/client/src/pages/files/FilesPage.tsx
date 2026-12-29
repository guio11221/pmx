import { useEffect, useRef, useState, type ReactNode } from "react";
import type { FileEntry, FileList } from "@pmx/link.ts";
import type { MachineInfo } from "@web/api.ts";
import { Dialog } from "@/components/Dialog.tsx";
import { Field, Form } from "@/components/Form.tsx";
import { Icon } from "@/components/Icon.tsx";
import { Menu } from "@/components/Menu.tsx";
import { PageHead } from "@/components/PageHead.tsx";
import { Empty, Panel, Waiting } from "@/components/Panel.tsx";
import { appFolders, bytes, crumbsOf, downloadFile, drafts, joinPath, sortEntries, splitPath, uploadFile, whyNoFiles } from "@/lib/files.ts";
import { ago, dateTime, plural, shortKey } from "@/lib/format.ts";
import { filesPath } from "@/lib/route.ts";
import { usePanel } from "@/live/PanelContext.ts";
import { FileEditor } from "./FileEditor.tsx";
import { NoAccess } from "./NoAccess.tsx";

type Naming = { type: "file" | "folder" } | { type: "rename"; name: string };
const NAMING = { file: { title: "Novo arquivo", button: "Criar arquivo" }, folder: { title: "Nova pasta", button: "Criar pasta" }, rename: { title: "Renomear", button: "Renomear" } };

/** Os arquivos dos servidores. Sem uma pasta, mostra por onde começar. */
export function FilesPage({ machineId, folder, file }: { machineId?: string; folder?: string; file?: string }): ReactNode {
  const { machines } = usePanel();
  const machine = machines.find((m) => m.id === machineId);
  if (machine && !whyNoFiles(machine)) return <Folder key={machine.id} machine={machine} folder={folder ?? ""} file={file} />;
  return (
    <>
      <PageHead title="Arquivos" />
      {(machine ? [machine] : machines).map((m) => (
        <Panel key={m.id} title={m.name} flush>
          {whyNoFiles(m) ? <NoAccess machine={m} /> : (
            <ul className="places">
              {appFolders(m).map(({ path, apps }) => <li key={path}><a href={filesPath(m.id, path)}><Icon name="folder" /><span>{apps.map(shortKey).join(", ")}<small>{path}</small></span></a></li>)}
              <li><a href={filesPath(m.id, "")}><Icon name="user" /><span>Pasta do usuário {m.terminal!.user}<small>Todas as outras pastas ficam a partir daqui</small></span></a></li>
            </ul>
          )}
        </Panel>
      ))}
      {!machines.length && <Panel><Empty>Conecte um servidor para ver os arquivos dele. <a href="#/servers">Ver como</a></Empty></Panel>}
    </>
  );
}

function Folder({ machine, folder, file }: { machine: MachineInfo; folder: string; file?: string }): ReactNode {
  const { askFile, confirm, notify, fail } = usePanel();
  const [list, setList] = useState<FileList>();
  const [problem, setProblem] = useState<string>();
  const [version, setVersion] = useState(0);
  const [filter, setFilter] = useState("");
  const [naming, setNaming] = useState<Naming>();
  const [moving, setMoving] = useState<string>();
  const [dropping, setDropping] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  const crumbs = useRef<HTMLElement>(null);
  const reload = () => setVersion((n) => n + 1);

  useEffect(() => setFilter(""), [folder]);
  useEffect(() => {
    let stale = false;
    askFile<FileList>(machine.id, { type: "list", path: folder }).then((read) => {
      if (stale) return;
      setList(read);
      setProblem(undefined);
    }, (e: Error) => !stale && setProblem(e.message));
    return () => { stale = true; };
  }, [askFile, machine.id, folder, version]);

  const here = list?.path ?? folder;
  // Em uma tela estreita, o que importa é o fim do caminho.
  useEffect(() => { crumbs.current!.scrollLeft = crumbs.current!.scrollWidth; }, [here]);
  const at = (name: string) => joinPath(here, name);
  const words = filter.trim().toLowerCase();
  const shown = list && sortEntries(list.entries).filter(({ name }) => name.toLowerCase().includes(words));
  const attempt = (work: Promise<unknown>, done: string) => work.then(() => { notify(done); reload(); }, (e: Error) => { fail(e.message); reload(); });

  const download = async (path: string) => {
    const name = splitPath(path).name;
    try {
      await downloadFile(askFile, machine.id, path, (share) => setMoving(`Baixando ${name}, ${Math.round(share * 100)}%`));
    } catch (e) {
      fail(`${name}: ${(e as Error).message}`);
    }
    setMoving(undefined);
  };
  const upload = async (files: File[]) => {
    const known = files.filter((f) => list?.entries.some((e) => e.name === f.name));
    if (known.length && !(await confirm({ title: `Substituir ${plural(known.length, "arquivo", "arquivos")}?`, text: `Já existe nesta pasta: ${known.map((f) => f.name).join(", ")}. O que está no servidor será trocado, sem volta.`, button: "Substituir" }))) return;
    let sent = 0;
    for (const item of files) {
      try {
        await uploadFile(askFile, machine.id, at(item.name), item, known.includes(item), (share) => setMoving(`Enviando ${item.name}, ${Math.round(share * 100)}%`));
        sent++;
      } catch (e) {
        fail(`${item.name}: ${(e as Error).message}`);
        break;
      }
    }
    setMoving(undefined);
    if (sent) notify(plural(sent, "arquivo enviado", "arquivos enviados"));
    reload();
  };
  const remove = async ({ name, kind, link }: FileEntry) => {
    const isFolder = kind === "folder" && !link;
    const text = isFolder ? "A pasta e tudo o que há nela serão apagados do servidor. Não há como desfazer." : link ? "Só o atalho é apagado. O que ele aponta continua." : "Ele será apagado do servidor. Não há como desfazer.";
    if (await confirm({ title: `Apagar ${name}?`, text, button: "Apagar" })) {
      await attempt(askFile(machine.id, { type: "delete", path: at(name) }), `Apagado: ${name}`);
      drafts.delete(`${machine.id} ${at(name)}`);
      if (file === name) location.hash = filesPath(machine.id, here);
    }
  };
  const giveName = async (name: string) => {
    if (/[/\\]/.test(name)) throw new Error("O nome não pode ter barras.");
    if (naming!.type === "rename") await askFile(machine.id, { type: "rename", path: at(naming!.name), name });
    else if (naming!.type === "folder") await askFile(machine.id, { type: "create-folder", path: at(name) });
    else await askFile(machine.id, { type: "write", path: at(name), content: "" });
    setNaming(undefined);
    reload();
    if (naming!.type === "file" || (naming!.type === "rename" && file === naming!.name)) location.hash = filesPath(machine.id, here, name);
  };

  return (
    <div className="files-page">
      <PageHead title="Arquivos" trail={[{ label: machine.name, href: "#/files" }]} note={moving}>
        <button type="button" disabled={!list} onClick={() => setNaming({ type: "folder" })}><Icon name="folder" />Nova pasta</button>
        <button type="button" disabled={!list} onClick={() => setNaming({ type: "file" })}><Icon name="plus" />Novo arquivo</button>
        <button type="button" className="primary" disabled={!list || moving !== undefined} onClick={() => picker.current!.click()}><Icon name="up" />Enviar</button>
        <input ref={picker} type="file" multiple hidden onChange={({ target }) => { void upload([...target.files!]); target.value = ""; }} />
      </PageHead>
      <nav ref={crumbs} className="crumbs" aria-label="Pasta">
        {here && crumbsOf(here).map((crumb) => <a key={crumb.path} href={filesPath(machine.id, crumb.path)}>{crumb.name}</a>)}
        <button type="button" className="icon-button" aria-label="Atualizar" title="Atualizar" onClick={reload}><Icon name="restart" /></button>
      </nav>
      <div className="files" data-editing={file ? "" : undefined}>
        <div className="file-list" data-dropping={dropping || undefined}
          onDragOver={(e) => { if (!list || moving || !e.dataTransfer.types.includes("Files")) return; e.preventDefault(); setDropping(true); }}
          onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setDropping(false); }}
          onDrop={(e) => {
            e.preventDefault();
            setDropping(false);
            // Uma pasta arrastada chega como um arquivo que não dá para ler.
            const items = [...e.dataTransfer.items].filter((item) => !item.webkitGetAsEntry()?.isDirectory);
            if (items.length < e.dataTransfer.items.length) fail("Só dá para enviar arquivos. Para uma pasta, envie um .zip.");
            const files = items.flatMap((item) => item.getAsFile() ?? []);
            if (files.length) void upload(files);
          }}>
          <input type="search" placeholder="Filtrar nesta pasta" aria-label="Filtrar nesta pasta" value={filter} onChange={(e) => setFilter(e.target.value)} />
          {problem && <p className="problem" role="alert">{problem}</p>}
          {!shown ? !problem && <Waiting /> : (
            <ul>
              {list.parent && !words && <li><a href={filesPath(machine.id, list.parent)}><Icon name="up" /><span>Pasta de cima</span></a></li>}
              {shown.map((entry) => {
                const { name, kind, link, changedAt } = entry;
                const inside = <><Icon name={kind === "folder" ? "folder" : "file"} /><span>{name}{link && <small>atalho</small>}{drafts.has(`${machine.id} ${at(name)}`) && <small className="unsaved">não salvo</small>}</span></>;
                return (
                  <li key={name}>
                    {kind === "other" ? <span className="muted">{inside}</span> : <a href={kind === "folder" ? filesPath(machine.id, at(name)) : filesPath(machine.id, here, name)} aria-current={file === name ? "page" : undefined}>{inside}</a>}
                    <small>{kind === "file" && bytes(entry.bytes)}</small>
                    <time title={changedAt ? dateTime(changedAt) : undefined}>{changedAt > 0 && ago(changedAt)}</time>
                    <Menu label={`Mais ações para ${name}`} items={[
                      kind === "file" && { label: "Baixar", icon: "download", disabled: moving !== undefined, onSelect: () => void download(at(name)) },
                      { label: "Renomear", icon: "file", onSelect: () => setNaming({ type: "rename", name }) },
                      { label: "Apagar", icon: "trash", danger: true, onSelect: () => void remove(entry) },
                    ]} />
                  </li>
                );
              })}
              {!shown.length && <li><Empty>{words ? "Nada com esse nome nesta pasta." : "Esta pasta está vazia."}</Empty></li>}
              {list.total > list.entries.length && <li><Empty>A pasta tem {list.total} itens. Aparecem os primeiros {list.entries.length}.</Empty></li>}
            </ul>
          )}
        </div>
        {file && here && <FileEditor key={at(file)} machine={machine} path={at(file)} onSaved={reload} onDownload={() => void download(at(file))} />}
      </div>
      {naming && (
        <Dialog title={NAMING[naming.type].title} onClose={() => setNaming(undefined)}>
          <Form submit={NAMING[naming.type].button} onSubmit={({ name }) => giveName(name!.trim())}>
            <Field label="Nome" name="name" maxLength={255} autoComplete="off" autoFocus defaultValue={naming.type === "rename" ? naming.name : undefined} />
          </Form>
        </Dialog>
      )}
    </div>
  );
}

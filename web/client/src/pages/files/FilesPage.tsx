import { useEffect, useReducer, useRef, useState, type ReactNode } from "react";
import type { FileEntry, FileList } from "@pmx/link.ts";
import type { MachineInfo } from "@web/api.ts";
import { Dialog } from "@/components/Dialog.tsx";
import { Field, Form } from "@/components/Form.tsx";
import { Icon } from "@/components/Icon.tsx";
import { Menu } from "@/components/Menu.tsx";
import { PageHead } from "@/components/PageHead.tsx";
import { Empty, Panel, Waiting } from "@/components/Panel.tsx";
import { appFolders, bytes, crumbsOf, downloadFile, drafts, joinPath, sortEntries, splitPath, uploadFile, whyNoFiles, type SortBy } from "@/lib/files.ts";
import { iconOf, imageTypeOf, kindOf } from "@/lib/fileKinds.ts";
import { ago, dateTime, plural, shortKey } from "@/lib/format.ts";
import { closeTab, dropTabs, fileId, moveTabs, openTab, openTabs } from "@/lib/openFiles.ts";
import { filesPath } from "@/lib/route.ts";
import { useSaved } from "@/lib/saved.ts";
import { useMedia } from "@/lib/useMedia.ts";
import { usePanel } from "@/live/PanelContext.ts";
import { FileEditor } from "./FileEditor.tsx";
import { FileImage } from "./FileImage.tsx";
import { FileTabs } from "./FileTabs.tsx";
import { NoAccess } from "./NoAccess.tsx";

type Naming = { type: "file" | "folder" } | { type: "rename"; name: string };
const NAMING = { file: { title: "Novo arquivo", button: "Criar arquivo" }, folder: { title: "Nova pasta", button: "Criar pasta" }, rename: { title: "Renomear", button: "Renomear" } };

const COLUMNS: Array<{ by: SortBy; label: string }> = [{ by: "name", label: "Nome" }, { by: "bytes", label: "Tamanho" }, { by: "changedAt", label: "Mudou" }];
interface Order {
  by: SortBy;
  down: boolean;
}
const isOrder = (value: unknown): value is Order => typeof value === "object" && value !== null && COLUMNS.some(({ by }) => by === (value as Order).by);
const isFlag = (value: unknown): value is boolean => typeof value === "boolean";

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
              {appFolders(m).map(({ path, apps }) => <li key={path}><a href={filesPath(m.id, path)}><span className="file-icon" data-kind="folder"><Icon name="folder" /></span><span><b>{apps.map(shortKey).join(", ")}</b><small>{path}</small></span></a></li>)}
              <li><a href={filesPath(m.id, "")}><span className="file-icon"><Icon name="user" /></span><span><b>Pasta do usuário {m.terminal!.user}</b><small>Todas as outras pastas ficam a partir daqui</small></span></a></li>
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
  // Uma pasta já vista aparece na hora, e é conferida em seguida.
  const [lists, setLists] = useState<Record<string, FileList>>({});
  const list = lists[folder];
  const [problem, setProblem] = useState<string>();
  const [version, setVersion] = useState(0);
  const [filter, setFilter] = useState("");
  const [naming, setNaming] = useState<Naming>();
  const [moving, setMoving] = useState<{ text: string; share: number }>();
  const [order, setOrder] = useSaved<Order>("pmx-files-order", { by: "name", down: false }, isOrder);
  const [listHidden, setListHidden] = useSaved("pmx-files-list-hidden", false, isFlag);
  const wide = useMedia("(min-width: 861px)");
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  const [dropping, setDropping] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  const crumbs = useRef<HTMLElement>(null);
  const reload = () => setVersion((n) => n + 1);

  useEffect(() => setFilter(""), [folder]);
  useEffect(() => {
    let stale = false;
    setProblem(undefined);
    askFile<FileList>(machine.id, { type: "list", path: folder }).then((read) => {
      if (stale) return;
      setLists((old) => ({ ...old, [folder]: read }));
    }, (e: Error) => !stale && setProblem(e.message));
    return () => { stale = true; };
  }, [askFile, machine.id, folder, version]);

  const here = list?.path ?? folder;
  const path = file && folder ? joinPath(folder, file) : undefined;
  useEffect(() => {
    if (!path) return;
    openTab(machine.id, path);
    redraw();
  }, [machine.id, path]);
  // Em uma tela estreita, o que importa é o fim do caminho.
  useEffect(() => { crumbs.current!.scrollLeft = crumbs.current!.scrollWidth; }, [here]);
  const at = (name: string) => joinPath(here, name);
  const words = filter.trim().toLowerCase();
  const shown = list && sortEntries(list.entries, order.by, order.down).filter(({ name }) => name.toLowerCase().includes(words));

  const goTo = (target: string) => { const { folder, name } = splitPath(target); location.hash = filesPath(machine.id, folder, name); };
  const close = async (target: string) => {
    const { name } = splitPath(target);
    if (drafts.has(fileId(machine.id, target)) && !(await confirm({ title: `Fechar ${name} sem salvar?`, text: "O que você mudou nele será perdido.", button: "Fechar sem salvar" }))) return;
    const next = closeTab(machine.id, target);
    if (target !== path) redraw();
    else if (next) goTo(next);
    else location.hash = filesPath(machine.id, here);
  };
  const copyPath = (target: string) => {
    // Sem https, o navegador não deixa copiar.
    if (!navigator.clipboard) return fail(`O navegador só copia com https. O caminho é ${target}`);
    navigator.clipboard.writeText(target).then(() => notify("Caminho copiado"), () => fail("O navegador não deixou copiar."));
  };

  const download = async (path: string) => {
    const name = splitPath(path).name;
    try {
      await downloadFile(askFile, machine.id, path, (share) => setMoving({ text: `Baixando ${name}`, share }));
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
        await uploadFile(askFile, machine.id, at(item.name), item, known.includes(item), (share) => setMoving({ text: `Enviando ${item.name}`, share }));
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
      const gone = await askFile(machine.id, { type: "delete", path: at(name) }).then(() => true, (e: Error) => { fail(e.message); return false; });
      reload();
      if (!gone) return;
      notify(`Apagado: ${name}`);
      dropTabs(machine.id, at(name));
      if (file === name) location.hash = filesPath(machine.id, here);
    }
  };
  const giveName = async (name: string) => {
    if (/[/\\]/.test(name)) throw new Error("O nome não pode ter barras.");
    if (naming!.type === "rename") {
      await askFile(machine.id, { type: "rename", path: at(naming!.name), name });
      moveTabs(machine.id, at(naming!.name), at(name));
    }
    else if (naming!.type === "folder") await askFile(machine.id, { type: "create-folder", path: at(name) });
    else await askFile(machine.id, { type: "write", path: at(name), content: "" });
    setNaming(undefined);
    reload();
    if (naming!.type === "file" || (naming!.type === "rename" && file === naming!.name)) location.hash = filesPath(machine.id, here, name);
  };

  const tabs = (
    <>
      {path && (wide
        ? <button type="button" className="icon-button" aria-label="Lista de arquivos" aria-pressed={!listHidden} title={listHidden ? "Mostrar a lista" : "Esconder a lista"} onClick={() => setListHidden(!listHidden)}><Icon name="sidebar" /></button>
        : <a className="icon-button" href={filesPath(machine.id, folder)} aria-label="Voltar para a pasta" title="Voltar para a pasta"><Icon name="folder" /></a>)}
      <FileTabs machineId={machine.id} current={path} onClose={(target) => void close(target)} />
    </>
  );
  const imageType = file && imageTypeOf(file);
  return (
    <div className="files-page">
      <header className="files-head">
        <h1 className="sr-only">Arquivos em {machine.name}</h1>
        <nav ref={crumbs} className="crumbs" aria-label="Pasta">
          <a className="crumbs-server" href="#/files" title="Todos os servidores"><Icon name="servers" />{machine.name}</a>
          {here && crumbsOf(here).map((crumb) => <a key={crumb.path} href={filesPath(machine.id, crumb.path)} data-root={crumb.name === "/" || undefined}>{crumb.name}</a>)}
        </nav>
        <Menu label="Ir para a pasta de um app" icon="apps" items={[
          ...appFolders(machine).map(({ path, apps }) => ({ label: apps.map(shortKey).join(", "), icon: "folder" as const, onSelect: () => { location.hash = filesPath(machine.id, path); } })),
          { label: `Pasta de ${machine.terminal!.user}`, icon: "user", onSelect: () => { location.hash = filesPath(machine.id, ""); } },
        ]} />
        <button type="button" className="icon-button" aria-label="Atualizar" title="Atualizar" onClick={reload}><Icon name="restart" /></button>
        <button type="button" disabled={!list} aria-label="Nova pasta" onClick={() => setNaming({ type: "folder" })}><Icon name="folder" /><span>Nova pasta</span></button>
        <button type="button" disabled={!list} aria-label="Novo arquivo" onClick={() => setNaming({ type: "file" })}><Icon name="plus" /><span>Novo arquivo</span></button>
        <button type="button" className="primary" disabled={!list || moving !== undefined} aria-label="Enviar arquivos" onClick={() => picker.current!.click()}><Icon name="upload" /><span>Enviar</span></button>
        <input ref={picker} type="file" multiple hidden onChange={({ target }) => { void upload([...target.files!]); target.value = ""; }} />
      </header>
      {!path && openTabs(machine.id).length > 0 && <div className="tabs-alone">{tabs}</div>}
      <div className="files" data-editing={path ? "" : undefined} data-list-hidden={(path && listHidden) || undefined}>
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
          <div className="file-list-head">
            <label className="file-filter"><Icon name="search" /><input type="search" placeholder="Filtrar nesta pasta" aria-label="Filtrar nesta pasta" value={filter} onChange={(e) => setFilter(e.target.value)} /></label>
            <div className="file-columns" role="group" aria-label="Ordenar">
              {COLUMNS.map(({ by, label }) => <button key={by} type="button" aria-pressed={order.by === by} title={`Ordenar por ${label.toLowerCase()}`} onClick={() => setOrder({ by, down: order.by === by ? !order.down : by !== "name" })}>{label}{order.by === by && <Icon name={order.down ? "down" : "up"} />}</button>)}
            </div>
          </div>
          {problem && <p className="problem" role="alert">{problem}</p>}
          {!shown ? !problem && <Waiting /> : (
            <ul>
              {list.parent && !words && <li><a href={filesPath(machine.id, list.parent)}><span className="file-icon"><Icon name="up" /></span><span>Pasta de cima</span></a></li>}
              {shown.map((entry) => {
                const { name, kind, link, changedAt } = entry;
                const inside = <><span className="file-icon" data-kind={kind === "folder" ? "folder" : kindOf(name)}><Icon name={kind === "folder" ? "folder" : iconOf(name)} /></span><span>{name}{link && <small>atalho</small>}{drafts.has(fileId(machine.id, at(name))) && <small className="unsaved">não salvo</small>}</span></>;
                return (
                  <li key={name}>
                    {kind === "other" ? <span className="muted">{inside}</span> : <a href={kind === "folder" ? filesPath(machine.id, at(name)) : filesPath(machine.id, here, name)} aria-current={file === name ? "page" : undefined}>{inside}</a>}
                    <small>{kind === "file" && bytes(entry.bytes)}</small>
                    <time title={changedAt ? dateTime(changedAt) : undefined}>{changedAt > 0 && ago(changedAt)}</time>
                    <Menu label={`Mais ações para ${name}`} items={[
                      kind === "file" && { label: "Baixar", icon: "download", disabled: moving !== undefined, onSelect: () => void download(at(name)) },
                      { label: "Copiar o caminho", icon: "copy", onSelect: () => copyPath(at(name)) },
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
        {path && (imageType
          ? <FileImage key={path} machine={machine} path={path} type={imageType} tabs={tabs} onDownload={() => void download(path)} />
          : <FileEditor key={path} machine={machine} path={path} tabs={tabs} onSaved={reload} onDraft={redraw} onDownload={() => void download(path)} />)}
      </div>
      {moving && <div className="file-progress" role="status"><p><span>{moving.text}</span><b>{Math.round(moving.share * 100)}%</b></p><progress value={moving.share} aria-label={moving.text} /></div>}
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

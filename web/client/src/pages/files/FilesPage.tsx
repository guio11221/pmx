import { useCallback, useEffect, useEffectEvent, useReducer, useRef, useState, type ReactNode } from "react";
import type { FileEntry, FileList } from "@pmx/link.ts";
import type { MachineInfo } from "@web/api.ts";
import { Dialog } from "@/components/Dialog.tsx";
import { Field, Form } from "@/components/Form.tsx";
import { Icon } from "@/components/Icon.tsx";
import { Menu, type MenuItem } from "@/components/Menu.tsx";
import { PageHead } from "@/components/PageHead.tsx";
import { Empty, Panel, Waiting } from "@/components/Panel.tsx";
import { appFolders, bytes, crumbsOf, downloadFile, drafts, joinPath, sortEntries, splitPath, uploadFile, whyNoFiles, type SortBy } from "@/lib/files.ts";
import { copyText } from "@/lib/copy.ts";
import { iconOf, kindOf } from "@/lib/fileKinds.ts";
import { ago, dateTime, plural, shortKey } from "@/lib/format.ts";
import { closeTab, dropTabs, fileId, isUnder, moveTabs, openTab, openTabs } from "@/lib/openFiles.ts";
import { projectRoot } from "@/lib/projectRoot.ts";
import { filesPath } from "@/lib/route.ts";
import { useSaved } from "@/lib/saved.ts";
import { useMedia } from "@/lib/useMedia.ts";
import { usePanel } from "@/live/PanelContext.ts";
import type { Jump } from "./editor/CodeEditor.tsx";
import { FileTabs } from "./FileTabs.tsx";
import { FileTree } from "./FileTree.tsx";
import { FileView } from "./FileView.tsx";
import { NoAccess } from "./NoAccess.tsx";
import { QuickOpen } from "./QuickOpen.tsx";
import { SearchPanel } from "./SearchPanel.tsx";

/** `folder`: onde fica o que ganha o nome. */
type Naming = { folder: string } & ({ type: "file" | "folder" } | { type: "rename"; name: string });
const NAMING = { file: { title: "Novo arquivo", button: "Criar arquivo" }, folder: { title: "Nova pasta", button: "Criar pasta" }, rename: { title: "Renomear", button: "Renomear" } };

const COLUMNS: Array<{ by: SortBy; label: string }> = [{ by: "name", label: "Nome" }, { by: "bytes", label: "Tamanho" }, { by: "changedAt", label: "Mudou" }];
interface Order {
  by: SortBy;
  down: boolean;
}
const isOrder = (value: unknown): value is Order => typeof value === "object" && value !== null && COLUMNS.some(({ by }) => by === (value as Order).by);
const isFlag = (value: unknown): value is boolean => typeof value === "boolean";

/** O nome do arquivo que está ao lado. */
function AsideHead({ path, onClose }: { path: string; onClose: () => void }): ReactNode {
  const { name } = splitPath(path);
  return <div className="aside-head"><span className="file-icon" data-kind={kindOf(name)}><Icon name={iconOf(name)} /></span><b title={path}>{name}</b><button type="button" className="icon-button" aria-label="Fechar o lado" title="Fechar o lado" onClick={onClose}><Icon name="close" /></button></div>;
}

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
  const { askFile, confirm, notify, fail, openTerminal } = usePanel();
  // Uma pasta já vista aparece na hora, e é conferida em seguida.
  const [lists, setLists] = useState<Record<string, FileList>>({});
  const list = lists[folder];
  const [problems, setProblems] = useState<Record<string, string>>({});
  const problem = problems[folder];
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
  /** O outro arquivo aberto, à direita deste. */
  const [aside, setAside] = useState<string>();
  const [jump, setJump] = useState<Jump>();
  const [picking, setPicking] = useState<"here" | "aside">();
  const [search, setSearch] = useState<"closed" | "open">();

  useEffect(() => setFilter(""), [folder]);
  /** As pastas já pedidas, e a vez de cada pedido: uma resposta atrasada não troca uma mais nova. */
  const asked = useRef(new Map<string, number>());
  const load = useCallback((target: string) => {
    const turn = (asked.current.get(target) ?? 0) + 1;
    asked.current.set(target, turn);
    const isLast = () => asked.current.get(target) === turn;
    askFile<FileList>(machine.id, { type: "list", path: target }).then((read) => {
      if (!isLast()) return;
      setLists((old) => ({ ...old, [target]: read }));
      setProblems(({ [target]: _, ...others }) => others);
    }, (e: Error) => isLast() && setProblems((old) => ({ ...old, [target]: e.message })));
  }, [askFile, machine.id]);
  const need = useCallback((target: string) => { if (!asked.current.has(target)) load(target); }, [load]);
  const reload = () => { for (const target of asked.current.keys()) load(target); };
  useEffect(() => load(folder), [load, folder]);

  const here = list?.path ?? folder;
  const path = file && folder ? joinPath(folder, file) : undefined;
  useEffect(() => {
    if (!path) return;
    openTab(machine.id, path);
    redraw();
    // Ao abrir aqui o que estava ao lado, os dois trocam de lugar.
    return () => { last.current = path; };
  }, [machine.id, path]);
  const last = useRef<string>(undefined);
  useEffect(() => {
    if (!path || aside !== path) return;
    const before = last.current;
    setAside(before !== path && before && openTabs(machine.id).includes(before) ? before : undefined);
  }, [machine.id, path, aside]);
  const beside = wide && path && aside !== path ? aside : undefined;
  // Dentro da árvore, abrir um arquivo de uma pasta mais funda não muda onde ela começa.
  const top = useRef<string>(undefined);
  if (!path || !top.current || !isUnder(here, top.current)) top.current = projectRoot(machine, here);
  const root = top.current;
  // Em uma tela estreita, o que importa é o fim do caminho.
  useEffect(() => { crumbs.current!.scrollLeft = crumbs.current!.scrollWidth; }, [here]);
  const words = filter.trim().toLowerCase();
  const shown = list && sortEntries(list.entries, order.by, order.down).filter(({ name }) => name.toLowerCase().includes(words));

  const goTo = (target: string) => { const { folder, name } = splitPath(target); location.hash = filesPath(machine.id, folder, name); };
  const openAside = (target: string) => {
    if (!path || !wide) return goTo(target);
    if (target === path) return;
    openTab(machine.id, target);
    setAside(target);
  };
  const openAt = (target: string, place?: Omit<Jump, "path">) => {
    if (place) setJump({ path: target, ...place });
    if (target !== beside) goTo(target);
  };
  const onShortcut = useEffectEvent((event: globalThis.KeyboardEvent) => {
    if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
    // No terminal embaixo, as teclas são dele: Ctrl P é o comando anterior.
    if ((event.target as Element).closest?.(".term-page")) return;
    const key = event.key.toLowerCase();
    const isPick = key === "p" && !event.shiftKey;
    if (!isPick && !(key === "f" && event.shiftKey)) return;
    // Sem isto, o navegador abriria a impressão.
    event.preventDefault();
    event.stopPropagation();
    if (!here || document.querySelector("dialog[open]")) return;
    if (isPick) setPicking("here");
    else setSearch("open");
  });
  useEffect(() => {
    // Antes do editor, que usa as mesmas teclas para outras coisas.
    const listen = (event: globalThis.KeyboardEvent) => onShortcut(event);
    addEventListener("keydown", listen, true);
    return () => removeEventListener("keydown", listen, true);
  }, []);
  const close = async (target: string) => {
    const { name } = splitPath(target);
    if (drafts.has(fileId(machine.id, target)) && !(await confirm({ title: `Fechar ${name} sem salvar?`, text: "O que você mudou nele será perdido.", button: "Fechar sem salvar" }))) return;
    const next = closeTab(machine.id, target);
    if (target === aside) setAside(undefined);
    if (target !== path) redraw();
    else if (next) goTo(next);
    else location.hash = filesPath(machine.id, here);
  };
  const copyPath = (target: string) => {
    void copyText(target).then((done) => (done ? notify("Caminho copiado") : fail(`O navegador não deixou copiar. O caminho é ${target}`)));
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
        await uploadFile(askFile, machine.id, joinPath(here, item.name), item, known.includes(item), (share) => setMoving({ text: `Enviando ${item.name}`, share }));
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
  const remove = async (folder: string, { name, kind, link }: FileEntry) => {
    const target = joinPath(folder, name);
    const isFolder = kind === "folder" && !link;
    const text = isFolder ? "A pasta e tudo o que há nela serão apagados do servidor. Não há como desfazer." : link ? "Só o atalho é apagado. O que ele aponta continua." : "Ele será apagado do servidor. Não há como desfazer.";
    if (await confirm({ title: `Apagar ${name}?`, text, button: "Apagar" })) {
      const gone = await askFile(machine.id, { type: "delete", path: target }).then(() => true, (e: Error) => { fail(e.message); return false; });
      load(folder);
      if (!gone) return;
      notify(`Apagado: ${name}`);
      dropTabs(machine.id, target);
      if (aside && isUnder(aside, target)) setAside(undefined);
      if (path && isUnder(path, target)) location.hash = filesPath(machine.id, folder);
    }
  };
  const giveName = async (name: string) => {
    if (/[/\\]/.test(name)) throw new Error("O nome não pode ter barras.");
    const { folder } = naming!;
    const target = joinPath(folder, name);
    if (naming!.type === "rename") {
      const from = joinPath(folder, naming!.name);
      await askFile(machine.id, { type: "rename", path: from, name });
      moveTabs(machine.id, from, target);
      if (aside && isUnder(aside, from)) setAside(target + aside.slice(from.length));
      if (path && isUnder(path, from)) goTo(target + path.slice(from.length));
    }
    else if (naming!.type === "folder") await askFile(machine.id, { type: "create-folder", path: target });
    else await askFile(machine.id, { type: "write", path: target, content: "" });
    setNaming(undefined);
    load(folder);
    if (naming!.type === "file") goTo(target);
  };

  const menuOf = (folder: string, entry: FileEntry): Array<MenuItem | false> => {
    const { name, kind } = entry;
    const target = joinPath(folder, name);
    return [
      kind === "file" && path !== undefined && wide && target !== path && { label: "Abrir ao lado", icon: "split", onSelect: () => openAside(target) },
      kind === "folder" && path !== undefined && { label: "Novo arquivo aqui", icon: "plus", onSelect: () => setNaming({ type: "file", folder: target }) },
      kind === "folder" && path !== undefined && { label: "Nova pasta aqui", icon: "folder", onSelect: () => setNaming({ type: "folder", folder: target }) },
      kind === "file" && { label: "Baixar", icon: "download", disabled: moving !== undefined, onSelect: () => void download(target) },
      kind === "folder" && { label: "Abrir terminal aqui", icon: "terminal", onSelect: () => openTerminal(machine.id, { folder: target }) },
      { label: "Copiar o caminho", icon: "copy", onSelect: () => copyPath(target) },
      { label: "Renomear", icon: "file", onSelect: () => setNaming({ type: "rename", folder, name }) },
      { label: "Apagar", icon: "trash", danger: true, onSelect: () => void remove(folder, entry) },
    ];
  };

  const tabs = (
    <>
      {path && (wide
        ? <button type="button" className="icon-button" aria-label="Lista de arquivos" aria-pressed={!listHidden} title={listHidden ? "Mostrar os arquivos" : "Esconder os arquivos"} onClick={() => setListHidden(!listHidden)}><Icon name="sidebar" /></button>
        : <a className="icon-button" href={filesPath(machine.id, folder)} aria-label="Voltar para a pasta" title="Voltar para a pasta"><Icon name="folder" /></a>)}
      <FileTabs machineId={machine.id} current={path} onClose={(target) => void close(target)} />
      {path && wide && !beside && <button type="button" className="icon-button" aria-label="Abrir outro arquivo ao lado" title="Abrir outro arquivo ao lado" onClick={() => setPicking("aside")}><Icon name="split" /></button>}
    </>
  );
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
        <button type="button" className="icon-button" disabled={!here} aria-label="Abrir um arquivo do projeto" title="Abrir um arquivo do projeto (Ctrl P)" onClick={() => setPicking("here")}><Icon name="file" /></button>
        <button type="button" className="icon-button" disabled={!here} aria-label="Buscar nos arquivos" title="Buscar nos arquivos (Ctrl Shift F)" aria-pressed={search === "open"} onClick={() => setSearch(search === "open" ? "closed" : "open")}><Icon name="search" /></button>
        <button type="button" className="icon-button" disabled={!here} aria-label="Abrir terminal nesta pasta" title="Abrir terminal nesta pasta" onClick={() => openTerminal(machine.id, { folder: here })}><Icon name="terminal" /></button>
        <button type="button" className="icon-button" aria-label="Atualizar" title="Atualizar" onClick={reload}><Icon name="restart" /></button>
        <button type="button" disabled={!list} aria-label="Nova pasta" onClick={() => setNaming({ type: "folder", folder: here })}><Icon name="folder" /><span>Nova pasta</span></button>
        <button type="button" disabled={!list} aria-label="Novo arquivo" onClick={() => setNaming({ type: "file", folder: here })}><Icon name="plus" /><span>Novo arquivo</span></button>
        <button type="button" className="primary" disabled={!list || moving !== undefined} aria-label="Enviar arquivos" onClick={() => picker.current!.click()}><Icon name="upload" /><span>Enviar</span></button>
        <input ref={picker} type="file" multiple hidden onChange={({ target }) => { void upload([...target.files!]); target.value = ""; }} />
      </header>
      {!path && openTabs(machine.id).length > 0 && <div className="tabs-alone">{tabs}</div>}
      <div className="files" data-editing={path ? "" : undefined} data-list-hidden={(path && listHidden && search !== "open") || undefined} data-beside={beside && ""} data-searching={search === "open" || undefined}>
        {search && <SearchPanel machineId={machine.id} root={root} hidden={search !== "open"} onPick={(target, place) => { openAt(target, place); if (!wide) setSearch("closed"); }} onClose={() => setSearch("closed")} />}
        <div className="file-list" hidden={search === "open"} data-dropping={dropping ? `Solte para enviar a ${splitPath(here).name || here}` : undefined}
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
          {path ? <><a className="tree-root" href={filesPath(machine.id, root)} title={root}><b>{splitPath(root).name || root}</b></a><FileTree machineId={machine.id} root={root} lists={lists} problems={problems} onNeed={need} onOpen={load} current={path} menuOf={menuOf} /></> : <>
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
                const inside = <><span className="file-icon" data-kind={kind === "folder" ? "folder" : kindOf(name)}><Icon name={kind === "folder" ? "folder" : iconOf(name)} /></span><span>{name}{link && <small>atalho</small>}{drafts.has(fileId(machine.id, joinPath(here, name))) && <small className="unsaved">não salvo</small>}</span></>;
                return (
                  <li key={name}>
                    {kind === "other" ? <span className="muted">{inside}</span> : <a href={kind === "folder" ? filesPath(machine.id, joinPath(here, name)) : filesPath(machine.id, here, name)}>{inside}</a>}
                    <small>{kind === "file" && bytes(entry.bytes)}</small>
                    <time title={changedAt ? dateTime(changedAt) : undefined}>{changedAt > 0 && ago(changedAt)}</time>
                    <Menu label={`Mais ações para ${name}`} items={menuOf(here, entry)} />
                  </li>
                );
              })}
              {!shown.length && <li><Empty>{words ? "Nada com esse nome nesta pasta." : "Esta pasta está vazia."}</Empty></li>}
              {list.total > list.entries.length && <li><Empty>A pasta tem {list.total} itens. Aparecem os primeiros {list.entries.length}.</Empty></li>}
            </ul>
          )}</>}
        </div>
        {path && <FileView key={path} machine={machine} path={path} tabs={tabs} jump={jump?.path === path ? jump : undefined} onSaved={() => load(splitPath(path).folder)} onDraft={redraw} onDownload={() => void download(path)} />}
        {beside && <FileView key={beside} machine={machine} path={beside} tabs={<AsideHead path={beside} onClose={() => setAside(undefined)} />} jump={jump?.path === beside ? jump : undefined} onSaved={() => load(splitPath(beside).folder)} onDraft={redraw} onDownload={() => void download(beside)} />}
      </div>
      {picking && <QuickOpen machineId={machine.id} root={root} open={openTabs(machine.id).filter((open) => open !== path)} aside={picking === "aside"} onPick={(target, { line, aside }) => {
        if (line) setJump({ path: target, line });
        if (aside) openAside(target);
        else openAt(target);
      }} onClose={() => setPicking(undefined)} />}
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

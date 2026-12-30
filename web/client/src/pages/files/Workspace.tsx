import { useCallback, useEffect, useEffectEvent, useMemo, useReducer, useRef, useState, type ReactNode } from "react";
import type { FileContent, FileEntry, FileList, FileSearch, GitStatus } from "@pmx/link.ts";
import type { MachineInfo } from "@web/api.ts";
import { Dialog } from "@/components/Dialog.tsx";
import { Field, Form } from "@/components/Form.tsx";
import { Icon, type IconName } from "@/components/Icon.tsx";
import { LogoMark } from "@/components/Logo.tsx";
import { Menu, type MenuItem } from "@/components/Menu.tsx";
import { useOpenIde } from "@/components/useOpenIde.tsx";
import { isActive } from "@/lib/appStatus.ts";
import { definitionsIn, marksOf } from "@/lib/codeSearch.ts";
import { copyText } from "@/lib/copy.ts";
import { downloadFile, drafts, fromEditor, joinPath, splitPath, uploadFile } from "@/lib/files.ts";
import { plural, splitKey } from "@/lib/format.ts";
import { closeTab, dropTabs, fileId, isUnder, moveTabs, openTab, openTabs } from "@/lib/openFiles.ts";
import { projectAround, projectsIn } from "@/lib/projectRoot.ts";
import { filesPath, openPage } from "@/lib/route.ts";
import { useSaved } from "@/lib/saved.ts";
import { useMedia } from "@/lib/useMedia.ts";
import { EDITORS, editorCommand, editorLink, isEditor, type EditorId } from "@/lib/vscode.ts";
import { usePanel } from "@/live/PanelContext.ts";
import { useAppControls } from "@/live/useAppControls.ts";
import { AppsPanel, appsUnder } from "./AppsPanel.tsx";
import { Crumbs } from "./Crumbs.tsx";
import type { Jump } from "./editor/CodeEditor.tsx";
import type { ActiveEditor } from "./FileEditor.tsx";
import { FileIcon } from "./FileIcon.tsx";
import { FileTabs } from "./FileTabs.tsx";
import { collapseTree, FileTree } from "./FileTree.tsx";
import { FileView } from "./FileView.tsx";
import { FolderList } from "./FolderList.tsx";
import { GitPanel } from "./GitPanel.tsx";
import { Picker, type Choice } from "./Picker.tsx";
import { QuickOpen } from "./QuickOpen.tsx";
import { SearchPanel } from "./SearchPanel.tsx";
import { SideGrip } from "./SideGrip.tsx";
import { VsCodeDialog } from "./VsCodeDialog.tsx";
import { Welcome, type Start } from "./Welcome.tsx";

/** `folder`: onde fica o que ganha o nome. */
type Naming = { folder: string } & ({ type: "file" | "folder" } | { type: "rename" | "copy"; name: string });
const NAMING = { file: { title: "Novo arquivo", button: "Criar arquivo" }, folder: { title: "Nova pasta", button: "Criar pasta" }, rename: { title: "Renomear", button: "Renomear" }, copy: { title: "Duplicar", button: "Duplicar" } };

type View = "files" | "search" | "git" | "apps";
const VIEWS: Array<{ view: View; icon: IconName; label: string; keys?: string }> = [
  { view: "files", icon: "copy", label: "Arquivos", keys: "Ctrl Shift E" }, { view: "search", icon: "search", label: "Buscar em todos os arquivos", keys: "Ctrl Shift F" },
  { view: "git", icon: "git", label: "Mudanças no Git", keys: "Ctrl Shift G" }, { view: "apps", icon: "apps", label: "Apps e scripts" },
];
/** A IDE instalada mostra um projeto só, e ainda não tem o Git nem os apps. */
const IDE_VIEWS = VIEWS.filter(({ view }) => view === "files" || view === "search");
/** Vazio: a lateral está escondida. */
const isView = (value: unknown): value is View | "" => value === "" || VIEWS.some(({ view }) => view === value);
const isAddresses = (value: unknown): value is Record<string, string> => typeof value === "object" && value !== null && !Array.isArray(value) && Object.values(value).every((v) => typeof v === "string");
const isFlag = (value: unknown): value is boolean => typeof value === "boolean";
/** A senha confirmada vale por 30 minutos. Voltar à página depois disso não pode pedi-la sozinho. */
const QUIET_MS = 25 * 60_000;
const OLD_IDE = "O PMX deste servidor é de uma versão anterior e ainda não mostra o Git. Atualize-o e rode: pmx link --restart";

/** "nota.txt" vira "nota copia.txt". */
function copyName(name: string): string {
  const at = name.lastIndexOf(".");
  return at > 0 ? `${name.slice(0, at)} copia${name.slice(at)}` : `${name} copia`;
}

/** O nome do arquivo que está ao lado. */
function AsideHead({ path, onClose }: { path: string; onClose: () => void }): ReactNode {
  const { name } = splitPath(path);
  return <div className="aside-head"><FileIcon name={name} /><b title={path}>{name}</b><button type="button" className="icon-button" aria-label="Fechar o lado" title="Fechar o lado" onClick={onClose}><Icon name="close" /></button></div>;
}

interface Props {
  machine: MachineInfo;
  folder: string;
  file?: string;
  at?: string;
  /** Na IDE instalada: sem o que leva a outras telas do painel. */
  standalone?: boolean;
}

/** Um projeto aberto para trabalhar: os arquivos, a busca, o Git e os apps de um lado, e o código do outro. */
export function Workspace({ machine, folder, file, at, standalone = false }: Props): ReactNode {
  const { askFile: ask, confirm, notify, fail, openTerminal, inspect } = usePanel();
  const { restart } = useAppControls();
  const { openIde, view: ideView } = useOpenIde();
  const views = standalone ? IDE_VIEWS : VIEWS;
  const hasIde = machine.terminal?.ide === true;
  // Uma pasta já vista aparece na hora, e é conferida em seguida.
  const [lists, setLists] = useState<Record<string, FileList>>({});
  const list = lists[folder];
  const [problems, setProblems] = useState<Record<string, string>>({});
  const [naming, setNaming] = useState<Naming>();
  const [moving, setMoving] = useState<{ text: string; share: number }>();
  const [wideView, setWideView] = useSaved<View | "">("pmx-ide-view", "files", isView);
  const [thinView, setThinView] = useState<View | "">("files");
  const wide = useMedia("(min-width: 861px)");
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  const [dropping, setDropping] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  /** O projeto ocupa a janela toda, sem o menu e a barra do painel. */
  const [wantsFull, setFull] = useSaved("pmx-ide-full", true, isFlag);
  const full = wantsFull || standalone;
  /** O endereço SSH de cada servidor, visto deste computador. */
  const [addresses, setAddresses] = useSaved<Record<string, string>>("pmx-editor-address", {}, isAddresses);
  const [outside, setOutside] = useSaved<EditorId>("pmx-editor", "vscode", isEditor);
  /** O que abrir depois de dizer o endereço. */
  const [asking, setAsking] = useState<{ path: string; line?: number }>();
  /** A raiz como lista, no lugar da tela de início. */
  const [listing, setListing] = useState(false);
  const [statusPlace, setStatusPlace] = useState<HTMLElement | null>(null);
  /** Dos dois lados, o último em que a pessoa mexeu. */
  const [onAside, setOnAside] = useState(false);
  /** O outro arquivo aberto, à direita deste. */
  const [aside, setAside] = useState<string>();
  const [jump, setJump] = useState<Jump>();
  const [picking, setPicking] = useState<"here" | "aside">();
  const [choosing, setChoosing] = useState<{ title: string; placeholder: string; empty: string; choices: Choice[] }>();
  const [searched, setSearched] = useState(false);
  const [seed, setSeed] = useState<{ word: string }>();
  const [git, setGit] = useState<{ root: string; status?: GitStatus; problem?: string }>();
  /** Muda quando algo por fora do editor pode ter mexido nos arquivos. */
  const [revision, touch] = useReducer((n: number) => n + 1, 0);
  const active: ActiveEditor = useRef(undefined);
  const usedAt = useRef(0);

  const askFile = useCallback(async (...request: Parameters<typeof ask>) => {
    const answer = await ask(...request);
    usedAt.current = Date.now();
    return answer;
  }, [ask]) as typeof ask;

  // Em uma tela estreita só cabe uma coisa, e "files" é o que está aberto.
  const wanted = wide ? wideView : thinView || "files";
  const view = wanted === "" || views.some((v) => v.view === wanted) ? wanted : "files";
  const setView = (next: View | "") => {
    if (next === "search") setSearched(true);
    if (wide) setWideView(next);
    else setThinView(next || "files");
  };
  const hasSide = wide ? view !== "" : view !== "files";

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
  // Um link com a linha, como o de um erro do log.
  useEffect(() => {
    const [line, column] = (at ?? "").split(":").map(Number);
    if (path && line) setJump({ path, line, column: column || undefined });
  }, [path, at]);
  const last = useRef<string>(undefined);
  useEffect(() => {
    if (!path || aside !== path) return;
    const before = last.current;
    setAside(before !== path && before && openTabs(machine.id, project).includes(before) ? before : undefined);
  }, [machine.id, path, aside]);
  // Fora de um projeto, entrar em uma pasta mais funda não muda onde a árvore começa.
  const top = useRef<string>(undefined);
  const project = projectAround(machine, here);
  if (project) top.current = project;
  else if (!top.current || !isUnder(here, top.current)) top.current = here;
  const root = top.current;
  // Ao trocar de projeto, o que estava ao lado fica no de antes.
  const beside = wide && path && aside && aside !== path && (!project || isUnder(aside, project)) ? aside : undefined;

  /** Só vale a resposta do último pedido, e do projeto que está aberto. */
  const gitTurn = useRef(0);
  const loadGit = useCallback(() => {
    if (!hasIde || !root || standalone) return;
    const turn = ++gitTurn.current;
    askFile<GitStatus>(machine.id, { type: "git-status", path: root }).then((status) => { if (turn === gitTurn.current) setGit({ root, status }); }, (e: Error) => { if (turn === gitTurn.current) setGit((old) => ({ root, status: old?.root === root ? old.status : undefined, problem: e.message })); });
  }, [askFile, hasIde, machine.id, root, standalone]);
  useEffect(loadGit, [loadGit]);
  const status = git?.root === root ? git.status : undefined;
  // O caminho do Git pode ter um atalho no meio, então vale o que ele respondeu.
  const marks = useMemo(() => (status?.root ? marksOf(status.root, status.files) : new Map()), [status]);
  const reload = () => {
    for (const target of asked.current.keys()) load(target);
    loadGit();
    touch();
  };
  // Na IDE, a área de trabalho continua aberta com o servidor desconectado. Quando ele volta, o que falhou é lido de novo.
  // Só então: ler sem precisar poderia pedir a senha sem a pessoa ter feito nada.
  const wasOnline = useRef(machine.online);
  const onBack = useEffectEvent(() => { if (Object.keys(problems).length) reload(); });
  useEffect(() => {
    if (machine.online && !wasOnline.current) onBack();
    wasOnline.current = machine.online;
  }, [machine.online]);
  const changedIn = (target: string) => { load(target); loadGit(); };
  // Quem volta para a página pode ter mexido nos arquivos pelo terminal ou em outro editor.
  const onReturn = useEffectEvent(() => { if (usedAt.current && Date.now() - usedAt.current < QUIET_MS) { loadGit(); touch(); } });
  useEffect(() => {
    const listen = () => onReturn();
    addEventListener("focus", listen);
    return () => removeEventListener("focus", listen);
  }, []);

  const goTo = (target: string) => { const { folder, name } = splitPath(target); openPage(filesPath(machine.id, folder, name)); if (!wide) setThinView("files"); };
  const openAside = (target: string) => {
    if (!path || !wide) return goTo(target);
    if (target === path) return;
    openTab(machine.id, target);
    setAside(target);
  };
  const openAt = (target: string, place?: Omit<Jump, "path">) => {
    if (place) setJump({ path: target, ...place });
    if (target !== beside) goTo(target);
    else if (!wide) setThinView("files");
  };
  const close = async (target: string) => {
    const { name } = splitPath(target);
    if (drafts.has(fileId(machine.id, target)) && !(await confirm({ title: `Fechar ${name} sem salvar?`, text: "O que você mudou nele será perdido.", button: "Fechar sem salvar" }))) return;
    const next = closeTab(machine.id, target, project);
    if (target === aside) setAside(undefined);
    if (target !== path) redraw();
    else if (next) goTo(next);
    else openPage(filesPath(machine.id, here));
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
  const upload = async (files: File[], to = here) => {
    // A lista pode ainda não ter sido lida, em uma pasta fechada da árvore.
    const { entries } = await askFile<FileList>(machine.id, { type: "list", path: to }).catch((e: Error) => { fail(e.message); return { entries: undefined }; });
    if (!entries) return;
    const known = files.filter((f) => entries.some((e) => e.name === f.name));
    if (known.length && !(await confirm({ title: `Substituir ${plural(known.length, "arquivo", "arquivos")}?`, text: `Já existe em ${splitPath(to).name || to}: ${known.map((f) => f.name).join(", ")}. O que está no servidor será trocado, sem volta.`, button: "Substituir" }))) return;
    let sent = 0;
    for (const item of files) {
      try {
        await uploadFile(askFile, machine.id, joinPath(to, item.name), item, known.includes(item), (share) => setMoving({ text: `Enviando ${item.name}`, share }));
        sent++;
      } catch (e) {
        fail(`${item.name}: ${(e as Error).message}`);
        break;
      }
    }
    setMoving(undefined);
    if (sent) notify(plural(sent, "arquivo enviado", "arquivos enviados"));
    changedIn(to);
    touch();
  };
  const uploadItems = (to: string, dropped: DataTransferItemList) => {
    // Uma pasta arrastada chega como um arquivo que não dá para ler.
    const items = [...dropped].filter((item) => item.kind === "file" && !item.webkitGetAsEntry()?.isDirectory);
    if (items.length < dropped.length) fail("Só dá para enviar arquivos. Para uma pasta, envie um .zip.");
    const files = items.flatMap((item) => item.getAsFile() ?? []);
    if (files.length && !moving) void upload(files, to);
  };
  const remove = async (folder: string, { name, kind, link }: FileEntry) => {
    const target = joinPath(folder, name);
    const isFolder = kind === "folder" && !link;
    const text = isFolder ? "A pasta e tudo o que há nela serão apagados do servidor. Não há como desfazer." : link ? "Só o atalho é apagado. O que ele aponta continua." : "Ele será apagado do servidor. Não há como desfazer.";
    if (await confirm({ title: `Apagar ${name}?`, text, button: "Apagar" })) {
      const gone = await askFile(machine.id, { type: "delete", path: target }).then(() => true, (e: Error) => { fail(e.message); return false; });
      changedIn(folder);
      if (!gone) return;
      notify(`Apagado: ${name}`);
      dropTabs(machine.id, target);
      if (aside && isUnder(aside, target)) setAside(undefined);
      if (path && isUnder(path, target)) openPage(filesPath(machine.id, folder));
    }
  };
  /** As abas, o que não foi salvo e o que está na tela acompanham o arquivo. */
  const follow = (from: string, to: string) => {
    moveTabs(machine.id, from, to);
    if (aside && isUnder(aside, from)) setAside(to + aside.slice(from.length));
    if (path && isUnder(path, from)) goTo(to + path.slice(from.length));
    else redraw();
  };
  const move = async (from: string, to: string) => {
    const { folder, name } = splitPath(from);
    if (!(await confirm({ title: `Mover ${name}?`, text: `De ${folder} para ${to}. O código que usa o caminho antigo não muda sozinho.`, button: "Mover" }))) return;
    try {
      await askFile(machine.id, { type: "move", path: from, folder: to });
      follow(from, joinPath(to, name));
    } catch (e) {
      fail((e as Error).message);
    }
    load(folder);
    changedIn(to);
  };
  const giveName = async (name: string) => {
    if (/[/\\]/.test(name)) throw new Error("O nome não pode ter barras.");
    const { folder, type } = naming!;
    const old = naming && "name" in naming ? joinPath(folder, naming.name) : "";
    const target = joinPath(folder, name);
    if (type === "rename") {
      await askFile(machine.id, { type: "rename", path: old, name });
      follow(old, target);
    } else if (type === "copy") await askFile(machine.id, { type: "copy", path: old, name });
    else if (type === "folder") await askFile(machine.id, { type: "create-folder", path: target });
    else await askFile(machine.id, { type: "write", path: target, content: "" });
    setNaming(undefined);
    changedIn(folder);
    if (type === "file" || type === "copy") goTo(target);
  };
  const saveAll = async () => {
    const mine = [...drafts].filter(([id]) => id.startsWith(`${machine.id} `) && (!project || isUnder(id.slice(machine.id.length + 1), project)));
    let saved = 0;
    const failed: string[] = [];
    for (const [id, draft] of mine) {
      const target = id.slice(machine.id.length + 1);
      try {
        const { content, version } = await askFile<FileContent>(machine.id, { type: "read", path: target });
        if (version !== draft.version) throw new Error("mudou no servidor depois que você abriu");
        await askFile(machine.id, { type: "write", path: target, content: fromEditor(draft.text, content), version });
        // Enquanto salvava, a pessoa pode ter continuado a digitar: aí fica para o próximo.
        if (drafts.get(id) === draft) drafts.delete(id);
        saved++;
      } catch (e) {
        failed.push(`${splitPath(target).name}: ${(e as Error).message}`);
      }
    }
    if (failed.length) fail(failed.join("\n"));
    if (saved) notify(plural(saved, "arquivo salvo", "arquivos salvos"));
    reload();
  };

  const define = async (word: string) => {
    const editor = active.current?.current;
    const from = editor?.path;
    const own = editor?.symbols().filter(({ name }) => name === word) ?? [];
    if (from && own.length === 1) return openAt(from, { line: own[0]!.line });
    const result = await askFile<FileSearch>(machine.id, { type: "search", path: root, query: word, matchCase: true, wholeWord: true }).catch((e: Error) => fail(e.message));
    if (!result) return;
    const found = definitionsIn(result.matches, word);
    const jumpTo = ({ file, line, column }: FileSearch["matches"][number]) => openAt(joinPath(root, file), { line, column, length: word.length });
    if (found.length === 1) return jumpTo(found[0]!);
    if (found.length) return setChoosing({ title: `Onde ${word} é definido`, placeholder: `${found.length} lugares definem ${word}`, empty: "Nenhum lugar com esse nome.", choices: found.map((match) => ({ label: `${match.file}:${match.line}`, detail: match.text.trim().slice(0, 60), icon: "code", onPick: () => jumpTo(match) })) });
    notify(`Não achei onde ${word} é definido neste projeto`);
  };
  const references = (word: string) => {
    setSeed({ word });
    setView("search");
  };
  const pickSymbol = () => {
    const editor = active.current?.current;
    if (!editor?.path) return;
    const target = editor.path;
    setChoosing({ title: "Ir para um lugar do arquivo", placeholder: `Função, classe ou título em ${splitPath(target).name}`, empty: "Nada para mostrar neste arquivo.", choices: editor.symbols().map(({ name, line, kind }) => ({ label: name, detail: `${kind}, linha ${line}`, icon: "code", onPick: () => openAt(target, { line }) })) });
  };
  const withWord = (use: (word: string) => unknown) => {
    const word = active.current?.current?.word();
    if (word) void use(word);
    else notify("Ponha o cursor em um nome");
  };
  const address = addresses[machine.id];
  const openOutside = (target: { path: string; line?: number }, editor = outside, at = address) => {
    const link = at && editorLink(editor, at, target.path, target.line);
    if (!link) return setAsking(target);
    if (target.line !== undefined && drafts.has(fileId(machine.id, target.path))) notify("O que você não salvou aqui não aparece lá");
    // O navegador entrega o link ao editor, e a página continua aberta.
    location.assign(link);
  };
  const copyCommand = () => {
    const command = address && editorCommand(outside, address, root);
    if (!command) return setAsking({ path: root });
    void copyText(command).then((done) => (done ? notify("Comando copiado. Rode no terminal do seu computador") : fail(`O navegador não deixou copiar. O comando é ${command}`)));
  };
  const outsideName = EDITORS[outside].label;
  const openHere = () => path !== undefined && openOutside({ path, line: active.current?.current?.path === path ? active.current.current.line : 1 });

  const openCommands = () => {
    const editor = active.current?.current;
    const apps = standalone ? [] : appsUnder(machine, root);
    const choices: Array<Choice | false | undefined> = [
      { label: "Abrir arquivo", detail: "Ctrl P", icon: "file", onPick: () => setPicking("here") },
      { label: "Buscar em todos os arquivos", detail: "Ctrl Shift F", icon: "search", onPick: () => setView("search") },
      editor && { label: "Salvar", detail: "Ctrl S", icon: "check", onPick: editor.save },
      { label: "Salvar todos", detail: "Ctrl Alt S", icon: "check", onPick: () => void saveAll() },
      editor?.canFormat && { label: "Formatar o arquivo", detail: "Shift Alt F", icon: "code", onPick: editor.format },
      editor && { label: "Ir para uma função, classe ou título", detail: "Ctrl Shift O", icon: "code", onPick: pickSymbol },
      editor && { label: "Ir para a definição", detail: "F12", icon: "code", onPick: () => withWord(define) },
      editor && { label: "Achar onde é usado", detail: "Shift F12", icon: "search", onPick: () => withWord(references) },
      editor && { label: "Buscar e trocar neste arquivo", detail: "Ctrl F", icon: "search", onPick: editor.find },
      editor?.inGit && { label: "Comparar com o último commit", icon: "compare", onPick: editor.compare },
      editor?.inGit && { label: "Próxima mudança", detail: "Alt F5", icon: "down", onPick: () => editor.goToChange(1) },
      editor?.inGit && { label: "Mudança anterior", detail: "Shift Alt F5", icon: "up", onPick: () => editor.goToChange(-1) },
      !standalone && { label: "Mudanças no Git e commit", detail: "Ctrl Shift G", icon: "git", onPick: () => setView("git") },
      !standalone && { label: "Apps e scripts", icon: "apps", onPick: () => setView("apps") },
      ...apps.filter(({ app }) => !app.off && isActive(app)).map((placed): Choice => ({ label: `Reiniciar ${splitKey(placed.app.key).name}`, icon: "restart", onPick: () => restart([placed]) })),
      ...apps.map(({ app }): Choice => ({ label: `Ver os logs de ${splitKey(app.key).name}`, icon: "logs", onPick: () => inspect({ machineId: machine.id, key: app.key }, "logs") })),
      !standalone && { label: "Abrir terminal na raiz do projeto", icon: "terminal", onPick: () => openTerminal(machine.id, { folder: root }) },
      !standalone && wide && { label: "Abrir na IDE", icon: "open-out", onPick: () => openIde({ machineId: machine.id, folder: root }) },
      !standalone && wide && { label: `Abrir o projeto no ${outsideName}`, icon: "open-out", onPick: () => openOutside({ path: root }) },
      !standalone && wide && path !== undefined && { label: `Abrir este arquivo no ${outsideName}`, icon: "open-out", onPick: openHere },
      { label: "Novo arquivo", icon: "plus", onPick: () => setNaming({ type: "file", folder: here }) },
      { label: "Nova pasta", icon: "folder", onPick: () => setNaming({ type: "folder", folder: here }) },
      path !== undefined && wide && { label: "Abrir outro arquivo ao lado", icon: "split", onPick: () => setPicking("aside") },
      path !== undefined && { label: "Fechar o arquivo", detail: "Alt W", icon: "close", onPick: () => void close(path) },
      path !== undefined && { label: "Copiar o caminho do arquivo", icon: "copy", onPick: () => copyPath(path) },
      !standalone && wide && { label: full ? "Mostrar o menu do painel" : "Ocupar a janela toda", icon: "expand", onPick: () => setFull(!full) },
      wide && { label: "Mostrar ou esconder a lateral", detail: "Ctrl B", icon: "sidebar", onPick: () => setView(view ? "" : "files") },
    ];
    setChoosing({ title: "Comandos", placeholder: "O que você quer fazer?", empty: "Nenhum comando com esse nome.", choices: choices.filter((c): c is Choice => Boolean(c)) });
  };

  const onShortcut = useEffectEvent((event: globalThis.KeyboardEvent) => {
    // No terminal embaixo, as teclas são dele: Ctrl P é o comando anterior.
    if ((event.target as Element).closest?.(".term-page")) return;
    const ctrl = event.ctrlKey || event.metaKey;
    const editor = active.current?.current;
    const keys = `${ctrl ? "ctrl " : ""}${event.shiftKey ? "shift " : ""}${event.altKey ? "alt " : ""}${/^F\d+$/.test(event.key) ? event.key : event.code.replace(/^Key/, "")}`.toLowerCase();
    const actions: Record<string, (() => unknown) | false | undefined> = {
      "ctrl p": () => setPicking("here"), "ctrl shift p": openCommands, "f1": openCommands,
      "ctrl shift f": () => setView("search"), "ctrl shift g": !standalone && (() => setView("git")), "ctrl shift e": () => setView("files"), "ctrl b": wide && (() => setView(view ? "" : "files")),
      "ctrl alt s": () => void saveAll(), "alt w": path !== undefined && (() => void close(path)),
      "ctrl shift o": editor && pickSymbol, "f12": editor && (() => withWord(define)), "shift f12": editor && (() => withWord(references)),
      "shift alt f": editor?.canFormat && editor.format, "alt f5": editor && (() => editor.goToChange(1)), "shift alt f5": editor && (() => editor.goToChange(-1)),
    };
    const action = actions[keys];
    if (!action) return;
    // Sem isto, o navegador abriria a impressão ou as ferramentas dele.
    event.preventDefault();
    event.stopPropagation();
    if (here && !event.repeat && !document.querySelector("dialog[open]")) action();
  });
  useEffect(() => {
    // Antes do editor, que usa as mesmas teclas para outras coisas.
    const listen = (event: globalThis.KeyboardEvent) => onShortcut(event);
    addEventListener("keydown", listen, true);
    return () => removeEventListener("keydown", listen, true);
  }, []);

  const menuOf = (folder: string, entry: FileEntry): Array<MenuItem | false> => {
    const { name, kind } = entry;
    const target = joinPath(folder, name);
    return [
      kind === "file" && path !== undefined && wide && target !== path && { label: "Abrir ao lado", icon: "split", onSelect: () => openAside(target) },
      kind === "folder" && { label: "Novo arquivo aqui", icon: "plus", onSelect: () => setNaming({ type: "file", folder: target }) },
      kind === "folder" && { label: "Nova pasta aqui", icon: "folder", onSelect: () => setNaming({ type: "folder", folder: target }) },
      kind === "file" && { label: "Baixar", icon: "download", disabled: moving !== undefined, onSelect: () => void download(target) },
      !standalone && kind === "folder" && { label: "Abrir terminal aqui", icon: "terminal", onSelect: () => openTerminal(machine.id, { folder: target }) },
      { label: "Copiar o caminho", icon: "copy", onSelect: () => copyPath(target) },
      kind === "file" && hasIde && { label: "Duplicar", icon: "copy", onSelect: () => setNaming({ type: "copy", folder, name }) },
      { label: "Renomear", icon: "file", onSelect: () => setNaming({ type: "rename", folder, name }) },
      { label: "Apagar", icon: "trash", danger: true, onSelect: () => void remove(folder, entry) },
    ];
  };

  const tabs = (
    <>
      <FileTabs machineId={machine.id} project={project} current={path} onClose={(target) => void close(target)} />
      {path && wide && !beside && <button type="button" className="icon-button" aria-label="Abrir outro arquivo ao lado" title="Abrir outro arquivo ao lado" onClick={() => setPicking("aside")}><Icon name="split" /></button>}
      {here && <Crumbs machineId={machine.id} project={project} folder={here} path={path} />}
    </>
  );
  const folderTools = (
    <div className="side-tools">
      <button type="button" className="icon-button" disabled={!list} aria-label="Novo arquivo" title="Novo arquivo" onClick={() => setNaming({ type: "file", folder: here })}><Icon name="file-new" /></button>
      <button type="button" className="icon-button" disabled={!list} aria-label="Nova pasta" title="Nova pasta" onClick={() => setNaming({ type: "folder", folder: here })}><Icon name="folder-new" /></button>
      <button type="button" className="icon-button" disabled={!list || moving !== undefined} aria-label="Enviar arquivos" title="Enviar arquivos do seu computador" onClick={() => picker.current!.click()}><Icon name="upload" /></button>
      <button type="button" className="icon-button" aria-label="Atualizar" title="Atualizar" onClick={reload}><Icon name="restart" /></button>
    </div>
  );
  const name = (root && splitPath(root).name) || root || "Arquivos";
  const starts = [
    { icon: "file", label: "Abrir arquivo", keys: "Ctrl P", onSelect: () => setPicking("here") },
    { icon: "search", label: "Buscar em todos os arquivos", keys: "Ctrl Shift F", onSelect: () => setView("search") },
    { icon: "menu", label: "Ver todos os comandos", keys: "Ctrl Shift P", onSelect: openCommands },
    { icon: "file-new", label: "Novo arquivo", onSelect: () => setNaming({ type: "file", folder: here }) },
    !standalone && { icon: "terminal", label: "Abrir terminal aqui", onSelect: () => openTerminal(machine.id, { folder: root }) },
    !standalone && { icon: "open-out", label: "Abrir na IDE", onSelect: () => openIde({ machineId: machine.id, folder: root }) },
    !standalone && { icon: "open-out", label: `Abrir no ${outsideName}`, onSelect: () => openOutside({ path: root }) },
    { icon: "logs", label: "Ver a pasta como lista", onSelect: () => setListing(true) },
  ].filter((start): start is Start => Boolean(start));
  const shared = { machine, root, revision, active, onDraft: redraw, onDefinition: (word: string) => void define(word) };
  const inUse = beside && onAside ? beside : path;
  const editorOf = (target: string, head: ReactNode) => <FileView key={target} {...shared} path={target} tabs={head} status={target === inUse ? statusPlace : null} jump={jump?.path === target ? jump : undefined} onSaved={() => changedIn(splitPath(target).folder)} onDownload={() => void download(target)} />;
  const changes = status?.files.length ?? 0;
  return (
    <div className="files-page" data-full={(wide && full) || undefined}>
      <header className="files-head">
        <h1 className="sr-only">Arquivos em {machine.name}</h1>
        <div className="head-project">
          {wide && full && !standalone && <a className="icon-button" href="/servers" aria-label="Voltar ao painel" title="Voltar ao painel"><LogoMark /></a>}
          {standalone ? <b title={root}>{name}</b> : <Menu label="Abrir outro projeto" icon="folder" text={name} items={[
            ...projectsIn(machine).filter((p) => p.root !== project).map((p) => ({ label: splitPath(p.root).name, icon: "folder" as const, onSelect: () => { openPage(filesPath(machine.id, p.root)); } })),
            { label: "Ver todos os projetos", icon: "servers", onSelect: () => { openPage(filesPath(machine.id)); } },
          ]} />}
        </div>
        <button type="button" className="head-search" disabled={!here} aria-label="Abrir arquivo" title="Abrir arquivo (Ctrl P)" onClick={() => setPicking("here")}><Icon name="search" /><span>Abrir arquivo em {name}</span><kbd>Ctrl P</kbd></button>
        <div className="head-tools">
          {wide && <button type="button" className="icon-button" aria-label="Lateral" title="Lateral (Ctrl B)" aria-pressed={hasSide} onClick={() => setView(view ? "" : "files")}><Icon name="sidebar" /></button>}
          {!standalone && wide && <button type="button" className="ide-button" disabled={!here} title="Abrir este projeto na PMX IDE, neste computador" onClick={() => openIde({ machineId: machine.id, folder: root })}>Abrir na IDE</button>}
          {!standalone && <button type="button" className="icon-button" disabled={!here} aria-label="Abrir terminal nesta pasta" title="Abrir terminal nesta pasta" onClick={() => openTerminal(machine.id, { folder: here })}><Icon name="terminal" /></button>}
          {!standalone && wide && here && <Menu label={`Abrir no ${outsideName}`} icon="open-out" items={[
            { label: `Abrir o projeto no ${outsideName}`, icon: "folder", onSelect: () => openOutside({ path: root }) },
            path !== undefined && { label: "Abrir este arquivo, na mesma linha", icon: "file", onSelect: openHere },
            { label: "Copiar o comando", icon: "copy", onSelect: copyCommand },
            { label: "Mudar o endereço ou o editor", icon: "settings", onSelect: () => setAsking({ path: root }) },
          ]} />}
          {!wide && <button type="button" className="icon-button" disabled={!here} aria-label="Comandos" title="Comandos" onClick={openCommands}><Icon name="menu" /></button>}
          {!standalone && wide && <button type="button" className="icon-button" aria-label={full ? "Mostrar o menu do painel" : "Ocupar a janela toda"} title={full ? "Mostrar o menu do painel" : "Ocupar a janela toda"} aria-pressed={full} onClick={() => setFull(!full)}><Icon name="expand" /></button>}
        </div>
        <input ref={picker} type="file" multiple hidden onChange={({ target }) => { void upload([...target.files!]); target.value = ""; }} />
      </header>
      <div className="ide">
        <nav className="ide-rail" aria-label="Lateral">
          {views.map((item) => (
            <button key={item.view} type="button" aria-pressed={view === item.view} aria-label={item.label} title={item.keys ? `${item.label} (${item.keys})` : item.label} disabled={!here} onClick={() => setView(view === item.view ? "" : item.view)}>
              <Icon name={item.icon} />{item.view === "git" && changes > 0 && <small aria-hidden="true">{changes > 99 ? "99+" : changes}</small>}
            </button>
          ))}
          {wide && <button type="button" className="rail-end" disabled={!here} aria-label="Comandos" title="Comandos (Ctrl Shift P)" onClick={openCommands}><Icon name="settings" /></button>}
        </nav>
        {here && (hasSide || searched) && (
          <div className="ide-side" hidden={!hasSide}>
            {(searched || view === "search") && <SearchPanel machineId={machine.id} root={root} hidden={view !== "search"} seed={seed} onPick={openAt} onReplaced={() => { loadGit(); touch(); }} onClose={() => setView(wide ? "files" : "")} />}
            {view === "files" && wide && (
              <div className="ide-tree">
                <header className="side-head">
                  <b title={root}>{name}</b>
                  {folderTools}
                  <button type="button" className="icon-button" aria-label="Fechar todas as pastas" title="Fechar todas as pastas" onClick={() => { collapseTree(machine.id, root); redraw(); }}><Icon name="collapse" /></button>
                </header>
                <FileTree machineId={machine.id} root={root} lists={lists} problems={problems} onNeed={need} onOpen={load} current={path ?? here} marks={marks} menuOf={menuOf}
                  onRename={(folder, { name }) => setNaming({ type: "rename", folder, name })} onRemove={(folder, entry) => void remove(folder, entry)} onMove={hasIde ? (from, to) => void move(from, to) : undefined} onUpload={uploadItems} />
              </div>
            )}
            {view === "git" && <GitPanel key={root} machine={machine} status={status} problem={hasIde ? git?.problem : OLD_IDE} onReload={loadGit} onOpen={(target) => openAt(target, { line: 1, diff: true })} onChanged={(paths) => {
              for (const target of paths) drafts.delete(fileId(machine.id, target));
              reload();
            }} />}
            {view === "apps" && <AppsPanel key={root} machine={machine} root={root} />}
            {wide && <SideGrip />}
          </div>
        )}
        {(wide || !hasSide) && (path ? (
          <div className="ide-main" data-beside={beside && ""} onFocus={(e) => setOnAside(beside !== undefined && e.currentTarget.lastElementChild!.contains(e.target))}>
            {editorOf(path, tabs)}
            {beside && editorOf(beside, <><AsideHead path={beside} onClose={() => setAside(undefined)} /><Crumbs machineId={machine.id} project={project} folder={splitPath(beside).folder} path={beside} /></>)}
          </div>
        ) : (
          <div className="ide-folder" data-dropping={dropping ? `Solte para enviar a ${splitPath(here).name || here}` : undefined}
            onDragOver={(e) => { if (!list || moving || !e.dataTransfer.types.includes("Files")) return; e.preventDefault(); setDropping(true); }}
            onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setDropping(false); }}
            onDrop={(e) => { e.preventDefault(); setDropping(false); uploadItems(here, e.dataTransfer.items); }}>
            {(openTabs(machine.id, project).length > 0 || here !== root || listing || !wide) && <div className="tabs-alone">{tabs}</div>}
            {wide && here && here === root && !listing && !problems[folder] ? <Welcome name={name} server={machine.name} place={root} starts={starts} status={status} onOpen={(target) => openAt(target, { line: 1, diff: true })} />
              : <FolderList machineId={machine.id} here={here} list={list} problem={problems[folder]} up={here === project ? undefined : list?.parent} tools={wide && view === "files" ? undefined : folderTools} menuOf={menuOf} />}
          </div>
        ))}
      </div>
      <footer className="ide-status">
        {standalone ? <span><Icon name="servers" />{machine.name}</span> : <a href={filesPath(machine.id)} title="Todos os projetos deste servidor"><Icon name="servers" />{machine.name}</a>}
        {status?.branch && <button type="button" title={`${status.branch}: ${changes ? plural(changes, "arquivo mudado", "arquivos mudados") : "nada mudou"}`} onClick={() => setView("git")}><Icon name="git" />{status.branch === "(detached)" ? "sem ramo" : status.branch}{changes > 0 && "*"}{status.behind > 0 && ` ↓${status.behind}`}{status.ahead > 0 && ` ↑${status.ahead}`}</button>}
        <span className="footer-gap" />
        <div ref={setStatusPlace} className="status-file" />
      </footer>
      {picking && <QuickOpen machineId={machine.id} root={root} open={openTabs(machine.id).filter((open) => open !== path)} aside={picking === "aside"} onPick={(target, { line, aside }) => {
        if (line) setJump({ path: target, line });
        if (aside) openAside(target);
        else openAt(target);
      }} onClose={() => setPicking(undefined)} />}
      {asking && <VsCodeDialog machine={machine} folder={root} editor={outside} address={address} onClose={() => setAsking(undefined)} onSave={(editor, at) => {
        setOutside(editor);
        setAddresses({ ...addresses, [machine.id]: at });
        setAsking(undefined);
        openOutside(asking, editor, at);
      }} />}
      {ideView}
      {choosing && <Picker {...choosing} onClose={() => setChoosing(undefined)} />}
      {moving && <div className="file-progress" role="status"><p><span>{moving.text}</span><b>{Math.round(moving.share * 100)}%</b></p><progress value={moving.share} aria-label={moving.text} /></div>}
      {naming && (
        <Dialog title={NAMING[naming.type].title} onClose={() => setNaming(undefined)}>
          <Form submit={NAMING[naming.type].button} onSubmit={({ name }) => giveName(name!.trim())}>
            <Field label="Nome" name="name" maxLength={255} autoComplete="off" autoFocus defaultValue={naming.type === "rename" ? naming.name : naming.type === "copy" ? copyName(naming.name) : undefined} />
          </Form>
        </Dialog>
      )}
    </div>
  );
}

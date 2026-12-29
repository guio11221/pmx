import { useEffect, useMemo, useState, type KeyboardEvent, type ReactNode } from "react";
import type { FileFind } from "@pmx/link.ts";
import { Dialog } from "@/components/Dialog.tsx";
import { Icon } from "@/components/Icon.tsx";
import { iconOf, kindOf } from "@/lib/fileKinds.ts";
import { joinPath, splitPath } from "@/lib/files.ts";
import { fuzzy } from "@/lib/fuzzy.ts";
import { isUnder } from "@/lib/openFiles.ts";
import { usePanel } from "@/live/PanelContext.ts";
import { OLD_SEARCH } from "./SearchPanel.tsx";

const MAX_SHOWN = 60;
/** A última lista de cada pasta, para a janela abrir pronta. É conferida em seguida. */
const known = new Map<string, FileFind>();

interface Props {
  machineId: string;
  root: string;
  /** Os arquivos abertos, que aparecem antes de digitar. */
  open: string[];
  /** A escolha vai para o lado do que está aberto. */
  aside: boolean;
  onPick: (path: string, options: { line?: number; aside: boolean }) => void;
  onClose: () => void;
}

/** Abre qualquer arquivo do projeto por um pedaço do nome. Com ":42" no fim, vai à linha. */
export function QuickOpen({ machineId, root, open, aside, onPick, onClose }: Props): ReactNode {
  const { askFile } = usePanel();
  const id = `${machineId} ${root}`;
  const [found, setFound] = useState(known.get(id));
  const [problem, setProblem] = useState<string>();
  const [text, setText] = useState("");
  const [position, setPosition] = useState(0);
  useEffect(() => {
    let stale = false;
    askFile<FileFind | undefined>(machineId, { type: "find", path: root }).then((read) => {
      if (!read) throw new Error(OLD_SEARCH);
      known.set(id, read);
      if (!stale) setFound(read);
    }).catch((e: Error) => !stale && setProblem(e.message));
    return () => { stale = true; };
  }, [askFile, machineId, root, id]);

  const [, name = "", line] = /^(.*?)(?::(\d*))?$/.exec(text.trim())!;
  const choices = useMemo(() => {
    if (!name) return open.filter((path) => isUnder(path, root)).map((path) => ({ file: path.slice(joinPath(root, "").length), at: [] as number[] })).reverse();
    return (found?.files ?? []).flatMap((file) => { const fit = fuzzy(name, file); return fit ? [{ file, ...fit }] : []; }).sort((a, b) => b.score - a.score).slice(0, MAX_SHOWN);
  }, [name, found, open, root]);
  const active = Math.min(position, choices.length - 1);
  const pick = (file: string | undefined, beside: boolean) => {
    if (file === undefined) return;
    onPick(joinPath(root, file), { line: Number(line) || undefined, aside: beside });
    onClose();
  };
  const onKeyDown = (event: KeyboardEvent) => {
    const step = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
    if (event.key === "Enter") pick(choices[active]?.file, aside || event.ctrlKey || event.metaKey);
    else if (step && choices.length) {
      const next = (active + step + choices.length) % choices.length;
      setPosition(next);
      document.getElementById(`file-choice-${next}`)?.scrollIntoView({ block: "nearest" });
    } else return;
    event.preventDefault();
  };
  return (
    <Dialog title="Abrir arquivo" bare onClose={onClose}>
      <div className="palette">
        <label className="palette-input">
          <Icon name="search" />
          <input type="text" autoFocus placeholder={aside ? "Nome do arquivo para abrir ao lado" : "Nome do arquivo"} autoComplete="off" spellCheck={false} value={text}
            role="combobox" aria-label="Abrir arquivo" aria-expanded="true" aria-controls="file-choices" aria-activedescendant={choices.length ? `file-choice-${active}` : undefined}
            onChange={(e) => { setText(e.target.value); setPosition(0); }} onKeyDown={onKeyDown} />
        </label>
        <ul id="file-choices" role="listbox" aria-label="Arquivos">
          {!name && choices.length > 0 && <li className="palette-group" role="presentation">Abertos</li>}
          {choices.map(({ file, at }, i) => {
            const { name: base } = splitPath(joinPath(root, file));
            const start = file.length - base.length;
            return (
              <li key={file} id={`file-choice-${i}`} role="option" aria-selected={i === active} onPointerMove={() => setPosition(i)} onClick={(e) => pick(file, aside || e.ctrlKey || e.metaKey)}>
                <span className="file-icon" data-kind={kindOf(base)}><Icon name={iconOf(base)} /></span>
                <span><Marked text={base} at={at.map((n) => n - start)} /></span>
                <small>{start > 0 && <bdi dir="ltr"><Marked text={file.slice(0, start - 1)} at={at} /></bdi>}</small>
              </li>
            );
          })}
        </ul>
        {problem ? <p className="empty bad">{problem}</p> : !choices.length && <p className="empty">{!found ? "Lendo os nomes dos arquivos…" : name ? "Nenhum arquivo com esse nome." : "Digite um pedaço do nome."}</p>}
        <p className="palette-foot">{found?.cut ? <span>O projeto é grande demais: faltam arquivos na lista.</span> : <><span><kbd>:42</kbd> vai à linha</span>{!aside && <span><kbd>Ctrl Enter</kbd> abre ao lado</span>}</>}</p>
      </div>
    </Dialog>
  );
}

/** O texto com as letras achadas em destaque. */
function Marked({ text, at }: { text: string; at: number[] }): ReactNode {
  const marked = new Set(at);
  return [...text].map((letter, i) => (marked.has(i) ? <b key={i}>{letter}</b> : letter));
}

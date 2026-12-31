import type { CSSProperties, ReactNode } from "react";
import type { MachineInfo } from "@web/api.ts";
import { Icon } from "@/components/Icon.tsx";
import { gigabytes, percent } from "@/lib/format.ts";
import { FONT_SIZES, shellPlace, THEMES, type TerminalLook } from "@/lib/terminalLook.ts";
import { whereOf } from "./places.ts";
import { KINDS } from "./TabBar.tsx";
import type { TerminalCenter, TerminalTab } from "./TerminalCenter.ts";

const STATES = { opening: "abrindo…", open: "conectado", waiting: "sem conexão", locked: "bloqueado", ended: "encerrado" };
/** Daqui para cima, o servidor está no limite. */
const HIGH = 0.9;

interface Props {
  center: TerminalCenter;
  tab: TerminalTab;
  machine: MachineInfo | undefined;
  color: string | undefined;
  look: TerminalLook;
  onLook: () => void;
}

/** Onde a pessoa está digitando, e como está o servidor. */
export function StatusBar({ center, tab, machine, color, look, onLook }: Props): ReactNode {
  const user = machine?.terminal?.user;
  const who = shellPlace(tab.title)?.who ?? (user && `${user}@${machine.hostname ?? machine.name}`);
  const system = machine?.online ? machine.system : undefined;
  const memory = system && system.memoryBytes / system.totalMemoryBytes;
  return (
    <footer className="term-foot" style={{ "--server": color } as CSSProperties}>
      <span className="term-server"><Icon name="servers" />{machine?.name ?? "Servidor"}</span>
      {tab.state !== "open" && <span className="term-state" data-kind={KINDS[tab.state]}><i aria-hidden="true" />{STATES[tab.state]}</span>}
      {who && <span className="term-who" data-root={user === "root" || undefined} title={user === "root" ? "Usuário root: os comandos rodam sem nenhuma restrição" : undefined}>{who}</span>}
      <span className="term-title">{tab.state === "waiting" ? "Volta sozinho quando a conexão voltar. O que está rodando continua por 5 minutos." : whereOf(tab)}</span>
      {system && <span className="term-use" data-high={system.cpuPercent >= HIGH * 100 || undefined} title="Uso da CPU do servidor">CPU <b>{percent(system.cpuPercent)}</b></span>}
      {system && <span className="term-use" data-high={memory! >= HIGH || undefined} title={`Memória do servidor: ${gigabytes(system.memoryBytes)} de ${gigabytes(system.totalMemoryBytes)}`}>Memória <b>{percent(memory! * 100)}</b></span>}
      <span className="term-cells" title="Colunas e linhas">{tab.size}</span>
      {/* O preventDefault deixa o foco no terminal. */}
      <span className="term-zoom" role="group" aria-label="Tamanho da letra" onMouseDown={(e) => e.preventDefault()}>
        <button type="button" aria-label="Diminuir a letra" title="Diminuir a letra (Ctrl −)" disabled={look.fontSize <= FONT_SIZES.min} onClick={() => center.resizeFont(-1)}>−</button>
        <button type="button" aria-label={`Letra de ${look.fontSize} pixels. Voltar ao normal`} title="Voltar ao normal (Ctrl 0)" onClick={() => center.resizeFont()}>{look.fontSize}</button>
        <button type="button" aria-label="Aumentar a letra" title="Aumentar a letra (Ctrl +)" disabled={look.fontSize >= FONT_SIZES.max} onClick={() => center.resizeFont(1)}>+</button>
      </span>
      <button type="button" className="term-theme-button" title="Mudar a aparência" onClick={onLook}><Icon name="palette" />{THEMES[look.theme].name}</button>
    </footer>
  );
}

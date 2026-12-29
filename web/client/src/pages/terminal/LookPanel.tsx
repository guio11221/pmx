import { useMemo, type CSSProperties, type ReactNode } from "react";
import { Icon } from "@/components/Icon.tsx";
import { Segmented } from "@/components/Segmented.tsx";
import { CURSORS, FONT_SIZES, FONTS, fontFamily, SPACINGS, THEMES, USUAL_LOOK, type TerminalLook, type TerminalTheme, type ThemeId } from "@/lib/terminalLook.ts";

const SAMPLE = "mmmmmWWWiiil10O";

/** As que este computador tem. O navegador não diz, mas o texto muda de largura quando a letra existe. */
function installedFonts(): string[] {
  const pen = document.createElement("canvas").getContext("2d");
  if (!pen) return [];
  const width = (family: string) => { pen.font = `40px ${family}`; return pen.measureText(SAMPLE).width; };
  return FONTS.filter((font) => ["serif", "sans-serif"].every((other) => width(`"${font}", ${other}`) !== width(other)));
}

/** A aparência do terminal. Cada escolha vale na hora, em todos os que estão abertos. */
export function LookPanel({ look, onChange, onClose }: { look: TerminalLook; onChange: (look: Partial<TerminalLook>) => void; onClose: () => void }): ReactNode {
  const fonts = useMemo(installedFonts, []);
  const size = (step: number) => onChange({ fontSize: look.fontSize + step });
  return (
    <aside className="term-look" aria-label="Aparência do terminal" onKeyDown={(e) => { if (e.key === "Escape") onClose(); }}>
      <header><h2>Aparência</h2><button type="button" className="icon-button" aria-label="Fechar a aparência" title="Fechar (Esc)" onClick={onClose}><Icon name="close" /></button></header>
      <div className="term-look-body">
        <section>
          <h3 id="look-theme">Tema</h3>
          <div className="term-themes" role="group" aria-labelledby="look-theme">
            {(Object.keys(THEMES) as ThemeId[]).map((id) => <ThemeCard key={id} theme={THEMES[id]} chosen={look.theme === id} onPick={() => onChange({ theme: id })} />)}
          </div>
        </section>
        <section>
          <h3 id="look-font">Letra</h3>
          <select aria-labelledby="look-font" value={look.font} style={{ fontFamily: fontFamily(look.font) }} onChange={(e) => onChange({ font: e.target.value })}>
            <option value="">Automática</option>
            {[...new Set([...fonts, ...(look.font ? [look.font] : [])])].map((font) => <option key={font} value={font}>{font}</option>)}
          </select>
          <div className="term-size" role="group" aria-label="Tamanho da letra">
            <button type="button" aria-label="Diminuir a letra" disabled={look.fontSize <= FONT_SIZES.min} onClick={() => size(-1)}>A−</button>
            <output>{look.fontSize} px</output>
            <button type="button" aria-label="Aumentar a letra" disabled={look.fontSize >= FONT_SIZES.max} onClick={() => size(1)}>A+</button>
          </div>
        </section>
        <section><h3>Espaço entre linhas</h3><Segmented label="Espaço entre linhas" options={SPACINGS} value={look.spacing} onChange={(spacing) => onChange({ spacing })} /></section>
        <section>
          <h3>Cursor</h3>
          <Segmented label="Cursor" options={CURSORS} value={look.cursor} onChange={(cursor) => onChange({ cursor })} />
          <label className="term-check"><input type="checkbox" checked={look.blink} onChange={(e) => onChange({ blink: e.target.checked })} />Piscando</label>
        </section>
        <button type="button" className="link-button" onClick={() => onChange(USUAL_LOOK)}>Voltar ao normal</button>
      </div>
    </aside>
  );
}

function ThemeCard({ theme: { name, background, foreground, accent, colors }, chosen, onPick }: { theme: TerminalTheme; chosen: boolean; onPick: () => void }): ReactNode {
  const color = (value: string): CSSProperties => ({ color: value });
  return (
    <button type="button" className="term-theme" aria-pressed={chosen} onClick={onPick}>
      <span className="term-sample" aria-hidden="true" style={{ background, color: foreground }}>
        <span><b style={color(accent)}>❯</b> pmx list</span>
        <span><i style={color(colors.green)}>●</i> api <i style={color(colors.blue)}>3000</i></span>
        <span className="term-swatches">{[colors.red, colors.yellow, colors.green, colors.cyan, colors.blue, colors.magenta].map((value, i) => <i key={i} style={{ background: value }} />)}</span>
      </span>
      <span className="term-theme-name">{name}{chosen && <Icon name="check" />}</span>
    </button>
  );
}

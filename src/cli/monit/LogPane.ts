import { styleText } from "node:util";
import type { LogLine } from "../logs/AppLogStream.ts";
import { plain, wrap } from "../ui/text.ts";

/** Linhas guardadas para rolar e buscar. */
const MAX_LINES = 5000;

/** O log do painel: guarda as linhas e o que a pessoa está vendo delas. Não mexe no terminal. */
export class LogPane {
  /** Ocupa a tela toda e quebra as linhas longas, em vez de cortar. */
  expanded = false;
  /** A pessoa está digitando a busca. */
  typing = false;
  private lines: LogLine[] = [];
  private onlyErrors = false;
  private term = "";
  /** Última linha à mostra quando pausado. Sem ela, o log acompanha o final. */
  private bottom: LogLine | undefined;
  /** Ocorrência da busca em que a pessoa está. */
  private match: LogLine | undefined;
  /** Tamanho do último desenho, para saber quanto é uma página. */
  private width = 1;
  private height = 1;

  constructor(lines: LogLine[] = []) {
    this.replace(lines);
  }

  get paused(): boolean {
    return this.bottom !== undefined;
  }

  get search(): string {
    return this.term;
  }

  get errorsOnly(): boolean {
    return this.onlyErrors;
  }

  /** Troca tudo, ao mudar de app. */
  replace(lines: LogLine[]): void {
    this.lines = [];
    this.live();
    this.match = undefined;
    this.push(lines);
  }

  push(lines: LogLine[]): void {
    this.lines = [...this.lines, ...lines.map(({ source, text }) => ({ source, text: plain(text) }))].slice(-MAX_LINES);
  }

  /** Volta a acompanhar o final. */
  live(): void {
    this.bottom = undefined;
  }

  toStart(): void {
    this.stopAt(0);
  }

  scrollLines(step: number): void {
    this.stopAt(this.bottomIndex(this.shown()) + step);
  }

  /** Anda uma tela, deixando uma linha em comum para a pessoa não se perder. */
  scrollPage(direction: -1 | 1): void {
    const shown = this.shown();
    const bottom = this.bottomIndex(shown);
    this.stopAt(direction < 0 ? Math.min(bottom - 1, this.firstFitting(shown, bottom)) : Math.max(bottom + 1, this.lastFitting(shown, bottom)));
  }

  toggleErrors(): void {
    this.onlyErrors = !this.onlyErrors;
    this.live();
    if (this.term) this.find(this.term);
  }

  /** Destaca o texto e vai para a ocorrência mais recente. Vazio limpa a busca. */
  find(term: string): void {
    this.term = term;
    this.match = this.matches().at(-1);
    this.live();
    this.showMatch();
  }

  /** Vai para outra ocorrência: -1 é a anterior, mais antiga. Dá a volta nas pontas. */
  findNext(direction: -1 | 1): void {
    const matches = this.matches();
    const index = this.match ? matches.indexOf(this.match) : -1;
    this.match = index < 0 ? matches.at(-1) : matches[(index + direction + matches.length) % matches.length];
    this.showMatch();
  }

  collapse(): void {
    this.expanded = false;
    this.find("");
  }

  /** O que está sendo mostrado, para o título. */
  note(): string {
    const parts: string[] = [];
    if (this.onlyErrors) parts.push(styleText("red", "só erros"));
    if (this.term) {
      const matches = this.matches();
      const position = this.match ? matches.indexOf(this.match) + 1 : 0;
      parts.push(matches.length ? `${position} de ${matches.length}` : styleText("yellow", "não encontrado"));
    }
    const shown = this.shown();
    const below = shown.length - 1 - this.bottomIndex(shown);
    parts.push(this.paused ? styleText("yellow", `pausado, ${below} abaixo`) : styleText("green", "ao vivo"));
    return parts.join(styleText("gray", " · "));
  }

  /** No máximo `height` linhas. Só passa de `width` o que o painel deve cortar. */
  render(width: number, height: number): string[] {
    this.width = Math.max(1, width);
    this.height = Math.max(1, height);
    const shown = this.shown();
    if (!shown.length) return [styleText("gray", this.onlyErrors ? "Nenhum erro no log." : "Nada no log ainda.")];
    const bottom = this.bottomIndex(shown);
    const rows = shown.slice(this.firstFitting(shown, bottom), bottom + 1).flatMap((line) => this.paint(line));
    return height > 0 ? rows.slice(-height) : [];
  }

  private shown(): LogLine[] {
    return this.onlyErrors ? this.lines.filter((line) => line.source === "error") : this.lines;
  }

  private matches(): LogLine[] {
    const pattern = this.pattern();
    return pattern ? this.shown().filter((line) => line.text.search(pattern) >= 0) : [];
  }

  private pattern(): RegExp | undefined {
    return this.term ? new RegExp(this.term.replace(/[\\^$.*+?()[\]{}|/]/g, "\\$&"), "giu") : undefined;
  }

  private showMatch(): void {
    if (this.match) this.stopAt(this.shown().indexOf(this.match));
  }

  /** Pausa com esta linha embaixo. No final, volta ao vivo; no começo, mantém a tela cheia. */
  private stopAt(index: number): void {
    const shown = this.shown();
    const target = Math.max(index, this.lastFitting(shown, 0));
    this.bottom = target < shown.length - 1 ? shown[target] : undefined;
  }

  private bottomIndex(shown: LogLine[]): number {
    // Uma linha antiga demais já saiu da memória: fica na mais antiga que restou.
    return this.bottom ? Math.max(0, shown.indexOf(this.bottom)) : shown.length - 1;
  }

  /** Primeira linha que aparece, ao menos em parte, com `bottom` no fim da tela. */
  private firstFitting(shown: LogLine[], bottom: number): number {
    let index = bottom;
    let rows = index >= 0 ? this.split(shown[index]!).length : 0;
    while (index > 0 && rows < this.height) rows += this.split(shown[--index]!).length;
    return Math.max(0, index);
  }

  /** Última linha que cabe inteira com `top` no começo da tela. */
  private lastFitting(shown: LogLine[], top: number): number {
    let index = top;
    let rows = index < shown.length ? this.split(shown[index]!).length : 0;
    while (index < shown.length - 1 && (rows += this.split(shown[index + 1]!).length) <= this.height) index++;
    return index;
  }

  private split(line: LogLine): string[] {
    return this.expanded ? wrap(line.text, this.width) : [line.text];
  }

  /** Pinta os erros e as ocorrências da busca, mesmo as que passam de uma linha para a outra. */
  private paint(line: LogLine): string[] {
    const pattern = this.pattern();
    const found = pattern ? [...line.text.matchAll(pattern)].map((m) => [m.index, m.index + m[0].length] as const) : [];
    const mark = line === this.match ? (["yellow", "inverse"] as const) : (["inverse"] as const);
    const normal = (text: string) => (text && line.source === "error" ? styleText("red", text) : text);
    let offset = 0;
    return this.split(line).map((row) => {
      const start = offset;
      offset += row.length;
      let result = "";
      let position = start;
      for (const [from, to] of found) {
        const [a, b] = [Math.max(from, start), Math.min(to, offset)];
        if (a >= b) continue;
        result += normal(line.text.slice(position, a)) + styleText([...mark], line.text.slice(a, b));
        position = b;
      }
      return result + normal(line.text.slice(position, offset));
    });
  }
}

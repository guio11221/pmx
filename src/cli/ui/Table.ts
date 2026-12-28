import { stripVTControlCharacters, styleText } from "node:util";

export interface Column {
  title: string;
  align?: "left" | "right";
}

/** Tabela com bordas. As células podem ter cores, que não contam na largura. */
export class Table {
  private readonly columns: Column[];
  private readonly rows: string[][] = [];

  constructor(columns: Column[]) {
    this.columns = columns;
  }

  add(row: string[]): void {
    this.rows.push(row);
  }

  toString(): string {
    const titles = this.columns.map((c) => c.title);
    const widths = titles.map((title, i) => Math.max(title.length, ...this.rows.map((row) => visibleLength(row[i]!))));
    const border = (left: string, middle: string, right: string) =>
      styleText("gray", left + widths.map((w) => "─".repeat(w + 2)).join(middle) + right);
    const wall = styleText("gray", "│");
    const line = (cells: string[]) =>
      `${wall}${cells.map((cell, i) => ` ${this.pad(cell, widths[i]!, i)} `).join(wall)}${wall}`;

    return [
      border("┌", "┬", "┐"),
      line(titles.map((title) => styleText(["bold", "cyan"], title))),
      border("├", "┼", "┤"),
      ...this.rows.map(line),
      border("└", "┴", "┘"),
    ].join("\n");
  }

  private pad(cell: string, width: number, column: number): string {
    const space = " ".repeat(width - visibleLength(cell));
    return this.columns[column]!.align === "right" ? space + cell : cell + space;
  }
}

function visibleLength(text: string): number {
  return stripVTControlCharacters(text).length;
}

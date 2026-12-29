import type { ReactNode } from "react";
import { Menu } from "@/components/Menu.tsx";
import { useSaved } from "@/lib/saved.ts";
import { LEVEL_FILTERS, type LevelFilter } from "./records.ts";

interface SavedFilter {
  query: string;
  level: LevelFilter;
}

const MAX_SAVED = 20;
const LEVEL_TEXT: Record<LevelFilter, string> = { all: "", warn: "avisos e erros", error: "só erros" };
const isFilters = (value: unknown): value is SavedFilter[] => Array.isArray(value) && value.every((f) => typeof f?.query === "string" && f.level in LEVEL_FILTERS);
const textOf = ({ query, level }: SavedFilter) => [query, LEVEL_TEXT[level]].filter(Boolean).join(" · ");

/** As buscas que a pessoa usa sempre, só neste navegador. */
export function SavedFilters({ query, level, onPick }: SavedFilter & { onPick: (filter: SavedFilter) => void }): ReactNode {
  const [saved, setSaved] = useSaved<SavedFilter[]>("pmx-logs-filters", [], isFilters);
  const current = { query: query.trim(), level };
  const is = (f: SavedFilter) => f.query === current.query && f.level === current.level;
  const known = saved.some(is);
  const isEmpty = !current.query && level === "all";
  return (
    <Menu label="Filtros salvos" icon="archive" items={[
      known ? { label: "Esquecer este filtro", icon: "trash", onSelect: () => setSaved(saved.filter((f) => !is(f))) }
        : { label: isEmpty ? "Busque algo para salvar o filtro" : "Salvar este filtro", icon: "plus", disabled: isEmpty, onSelect: () => setSaved([current, ...saved].slice(0, MAX_SAVED)) },
      ...saved.map((filter) => ({ label: textOf(filter), icon: is(filter) ? "check" as const : "search" as const, onSelect: () => onPick(filter) })),
    ]} />
  );
}

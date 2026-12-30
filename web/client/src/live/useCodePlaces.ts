import type { FileList } from "@pmx/link.ts";
import { mapPathOf, mayHaveMap, originalPlace, type Place } from "@/lib/codePlaces.ts";
import { readWhole, splitPath, whyNoFiles } from "@/lib/files.ts";
import { projectAround } from "@/lib/projectRoot.ts";
import { filesPath, openPage } from "@/lib/route.ts";
import type { LogTarget } from "@web/api.ts";
import { LOCKED, usePanel } from "./PanelContext.ts";

const MAX_MAP = 20 * 1024 * 1024;

export interface CodePlaces {
  /** Onde o app roda, de onde partem os caminhos relativos. */
  cwd?: string;
  /** O projeto do app, para abrir na IDE. */
  root?: string;
  hrefOf: (place: Place) => string;
  open: (place: Place) => Promise<void>;
}

/** Leva de um erro deste app à linha do código. Ausente se não dá para ver os arquivos do servidor. */
export function useCodePlaces({ machineId, key }: LogTarget): CodePlaces | undefined {
  const { machines, askFile, fail } = usePanel();
  const machine = machines.find((m) => m.id === machineId);
  if (!machine || whyNoFiles(machine)) return undefined;
  const cwd = machine.apps.find((app) => app.key === key)?.cwd;
  const hrefOf = ({ path, line, column }: Place) => {
    const { folder, name } = splitPath(path);
    return filesPath(machineId, folder, name, { line, column });
  };
  /** O arquivo de antes de compilar, se o compilador deixou o mapa e o original está no servidor. */
  const sourceOf = async (place: Place): Promise<Place | undefined> => {
    if (!mayHaveMap(place.path)) return undefined;
    const parts = await readWhole(askFile, machineId, mapPathOf(place.path), () => undefined, MAX_MAP);
    const source = originalPlace(JSON.parse(await new Blob(parts).text()), place, cwd);
    if (!source) return undefined;
    const { folder, name } = splitPath(source.path);
    const { entries } = await askFile<FileList>(machineId, { type: "list", path: folder });
    return entries.some((entry) => entry.name === name) ? source : undefined;
  };
  const open = async (place: Place) => {
    try {
      openPage(hrefOf((await sourceOf(place)) ?? place));
    } catch (e) {
      // Quem desistiu da senha não quer ser perguntado de novo na outra tela.
      if ((e as Error).message === LOCKED) return fail(LOCKED);
      // Sem mapa, o que foi citado é o que há para abrir.
      openPage(hrefOf(place));
    }
  };
  return { cwd, root: cwd && (projectAround(machine, cwd) ?? cwd), hrefOf, open };
}

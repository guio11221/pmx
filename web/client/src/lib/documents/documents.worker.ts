import { readSlides } from "./slides.ts";
import { readCsv, readWorkbook } from "./workbook.ts";
import { listZip } from "./zip.ts";

const READERS = { sheet: readWorkbook, slides: readSlides, archive: listZip, csv: (data: Uint8Array) => [readCsv(new TextDecoder().decode(data))] };
export type ReaderKind = keyof typeof READERS;
export type ReadResult<K extends ReaderKind> = ReturnType<(typeof READERS)[K]>;

addEventListener("message", ({ data: { kind, data } }: MessageEvent<{ kind: ReaderKind; data: Uint8Array }>) => {
  try {
    postMessage({ result: READERS[kind](data) });
  } catch (e) {
    postMessage({ error: (e as Error).message });
  }
});

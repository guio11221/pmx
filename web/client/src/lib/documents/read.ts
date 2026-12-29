import type { ReaderKind, ReadResult } from "./documents.worker.ts";

/** Lê o documento em segundo plano: uma planilha grande travaria a página. */
export function readDocument<K extends ReaderKind>(kind: K, data: Uint8Array): { result: Promise<ReadResult<K>>; cancel: () => void } {
  const worker = new Worker(new URL("./documents.worker.ts", import.meta.url), { type: "module" });
  const result = new Promise<ReadResult<K>>((resolve, reject) => {
    worker.onmessage = ({ data: answer }: MessageEvent<{ result?: ReadResult<K>; error?: string }>) => (answer.error === undefined ? resolve(answer.result!) : reject(new Error(answer.error)));
    worker.onerror = () => reject(new Error("O navegador não conseguiu ler este documento. Baixe-o para ver."));
  }).finally(() => worker.terminate());
  worker.postMessage({ kind, data });
  return { result, cancel: () => worker.terminate() };
}

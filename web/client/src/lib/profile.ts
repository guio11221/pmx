/** Lê os perfis que o Node gera, para dizer onde o tempo ou a memória foi parar. */

interface CallFrame {
  functionName: string;
  url: string;
  lineNumber: number;
}

interface CpuProfile {
  nodes: Array<{ id: number; callFrame: CallFrame }>;
  samples?: number[];
  timeDeltas?: number[];
}

interface MemoryNode {
  callFrame: CallFrame;
  selfSize: number;
  children: MemoryNode[];
}

export interface ProfileRow {
  name: string;
  place: string;
  /** Microssegundos ou bytes. */
  value: number;
}

export interface ProfileSummary {
  /** Do maior para o menor. */
  rows: ProfileRow[];
  total: number;
  /** Só na CPU: tempo em que o app não tinha o que fazer. */
  idle: number;
}

const MAX_ROWS = 15;
const NAMES: Record<string, string> = { "(garbage collector)": "Limpeza de memória", "(program)": "Código interno do Node" };

function pathOf(url: string): string {
  const path = url.replace(/^file:\/\/\/?/, "");
  try {
    return decodeURI(path);
  } catch {
    return path; // Tem um "%" que não é código de nada.
  }
}

function summarize(items: Iterable<{ callFrame: CallFrame; value: number }>): ProfileSummary {
  const rows = new Map<string, ProfileRow>();
  let total = 0;
  let idle = 0;
  for (const { callFrame, value } of items) {
    if (callFrame.functionName === "(idle)") {
      idle += value;
      continue;
    }
    total += value;
    const { functionName, url, lineNumber } = callFrame;
    const id = `${functionName} ${url} ${lineNumber}`;
    const row = rows.get(id) ?? { name: NAMES[functionName] ?? (functionName || "(sem nome)"), place: url ? `${pathOf(url)}:${lineNumber + 1}` : "", value: 0 };
    row.value += value;
    rows.set(id, row);
  }
  const sorted = [...rows.values()].filter((r) => r.value > 0).sort((a, b) => b.value - a.value).slice(0, MAX_ROWS);
  return { rows: sorted, total, idle };
}

export function summarizeCpu({ nodes, samples = [], timeDeltas = [] }: CpuProfile): ProfileSummary {
  const time = new Map<number, number>();
  samples.forEach((id, i) => time.set(id, (time.get(id) ?? 0) + Math.max(0, timeDeltas[i] ?? 0)));
  return summarize(nodes.map(({ id, callFrame }) => ({ callFrame, value: time.get(id) ?? 0 })));
}

export function summarizeMemory({ head }: { head: MemoryNode }): ProfileSummary {
  const all: MemoryNode[] = [head];
  for (const node of all) all.push(...node.children); // A lista cresce enquanto é percorrida.
  return summarize(all.map(({ callFrame, selfSize }) => ({ callFrame, value: selfSize })));
}

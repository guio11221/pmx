import type { AppInside } from "../../../../src/shared/protocol.ts";
import { count, megabytes, percent } from "./format.ts";

export interface MetricItem {
  name: string;
  value: string;
  title?: string;
}

export const shortMs = (ms: number): string => `${ms.toLocaleString("pt-BR", { maximumFractionDigits: ms < 10 ? 1 : 0 })} ms`;

/** O que o Node diz sobre ele mesmo. */
export function nodeMetrics({ http, handles, loopUse, ...inside }: AppInside): MetricItem[] {
  return [
    { name: "Heap em uso", value: megabytes(inside.heapUsedBytes), title: "Memória ocupada pelos objetos do JavaScript" },
    { name: "Heap reservado", value: megabytes(inside.heapTotalBytes) },
    { name: "Uso do heap", value: percent((inside.heapUsedBytes / Math.max(1, inside.heapTotalBytes)) * 100) },
    ...(handles === undefined ? [] : [{ name: "Recursos abertos", value: count(handles), title: "Conexões, timers e arquivos que o app mantém" }]),
    { name: "Atraso do event loop", value: shortMs(inside.loopDelayMs), title: "Quanto uma tarefa espera a vez. Atrasos abaixo de 16 ms aparecem como 0" },
    { name: "Atraso p95", value: shortMs(inside.loopDelayP95Ms), title: "95 de cada 100 medições ficaram abaixo disto" },
    ...(loopUse === undefined ? [] : [{ name: "Event loop ocupado", value: percent(loopUse * 100) }]),
    ...(http ? [
      { name: "Pedidos por minuto", value: count(http.perMinute) },
      { name: "Falhas por minuto", value: count(http.failuresPerMinute), title: "Respostas 5xx" },
      ...(http.p50Ms === undefined ? [] : [{ name: "Resposta típica", value: shortMs(http.p50Ms), title: "Metade dos pedidos foi mais rápida que isto" }]),
      ...(http.p95Ms === undefined ? [] : [{ name: "Resposta p95", value: shortMs(http.p95Ms), title: "95 de cada 100 pedidos foram mais rápidos que isto" }]),
    ] : []),
  ];
}

/** O que o próprio app publica. */
export const ownMetrics = ({ metrics }: AppInside): MetricItem[] =>
  metrics.map(({ name, value, unit }) => ({ name, value: `${typeof value === "number" ? value.toLocaleString("pt-BR", { maximumFractionDigits: 2 }) : value}${unit ? ` ${unit}` : ""}` }));

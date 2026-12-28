import { useCallback, useEffect, useRef, useState } from "react";
import type { LinkAction, LinkLogLine } from "@pmx/link.ts";
import { targetId } from "@/lib/target.ts";
import type { LiveMessage, LogTarget, MachineInfo, PageMessage } from "@web/api.ts";

/** Divididas entre os apps, para um que escreve muito não apagar o log dos outros. */
const MAX_LOG_LINES = 10_000;
const RETRY_MS = 2000;
const BUSY: Record<LinkAction, string> = { start: "iniciando…", stop: "parando…", restart: "reiniciando…" };

/** Uma linha de log com um número que não muda, para o React reaproveitar o que já desenhou. */
export interface LogEntry extends LinkLogLine, LogTarget {
  id: number;
  /** Quando chegou. As linhas antigas não têm horário. */
  at?: number;
}

export interface Live {
  /** Ausente até a primeira resposta. */
  machines?: MachineInfo[];
  connected: boolean;
  /** Muda quando os problemas mudam no servidor. */
  issuesVersion: number;
  log: LogEntry[];
  /** Ação em andamento, por "máquina projeto/app". */
  busy: ReadonlyMap<string, string>;
  act: (machineId: string, method: LinkAction, keys: string[]) => Promise<string[]>;
}

/** Junta as linhas novas de um app e tira as mais antigas dele que passarem do limite. */
function addLines(old: LogEntry[], added: LogEntry[], max: number): LogEntry[] {
  const all = [...old, ...added.slice(-max)];
  const [first] = added;
  if (!first) return all;
  const isSame = (l: LogEntry) => l.machineId === first.machineId && l.key === first.key;
  let excess = all.filter(isSame).length - max;
  return excess > 0 ? all.filter((l) => !(isSame(l) && excess-- > 0)) : all;
}

/** A conexão com o servidor: tudo o que a página mostra ao vivo chega por aqui. */
export function useLive(targets: LogTarget[], onSignedOut: () => void): Live {
  const [machines, setMachines] = useState<MachineInfo[]>();
  const [connected, setConnected] = useState(true);
  const [issuesVersion, setIssuesVersion] = useState(0);
  const [log, setLog] = useState<LogEntry[]>([]);
  const [busy, setBusy] = useState<ReadonlyMap<string, string>>(new Map());
  const socket = useRef<WebSocket>(undefined);
  const pending = useRef(new Map<string, (errors: string[]) => void>());
  const nextId = useRef(0);
  const following = useRef<string[]>([]);
  const signedOut = useRef(onSignedOut);
  signedOut.current = onSignedOut;

  const send = useCallback((message: PageMessage) => {
    if (socket.current?.readyState !== WebSocket.OPEN) return false;
    socket.current.send(JSON.stringify(message));
    return true;
  }, []);

  useEffect(() => {
    let closed = false;
    let retry: ReturnType<typeof setTimeout>;
    const connect = () => {
      const ws = new WebSocket(`${location.origin.replace(/^http/, "ws")}/live`);
      socket.current = ws;
      ws.onopen = () => setConnected(true);
      ws.onmessage = ({ data }) => {
        const message = JSON.parse(data as string) as LiveMessage;
        if (message.type === "machines") setMachines(message.machines);
        else if (message.type === "machine") setMachines((old) => old?.map((m) => (m.id === message.machine.id ? message.machine : m)));
        else if (message.type === "result") pending.current.get(message.id)?.(message.errors);
        else if (message.type === "issues") setIssuesVersion((n) => n + 1);
        else if (following.current.includes(targetId(message))) {
          const { machineId, key, reset } = message;
          const at = reset ? undefined : Date.now();
          const added = message.lines.map((line) => ({ ...line, machineId, key, at, id: nextId.current++ }));
          const max = Math.floor(MAX_LOG_LINES / following.current.length);
          setLog((old) => addLines(reset ? old.filter((l) => targetId(l) !== targetId(message)) : old, added, max));
        }
      };
      ws.onclose = () => {
        if (closed) return;
        setConnected(false);
        for (const resolve of pending.current.values()) resolve(["A conexão caiu antes da resposta. Confira a situação do app."]);
        // O navegador não diz por que a conexão foi recusada: pergunta se o login ainda vale.
        void fetch("/api/session")
          .then((r) => (r.ok ? r.json() : undefined))
          .then((session?: { user?: object }) => session && !session.user && signedOut.current())
          .catch(() => {});
        retry = setTimeout(connect, RETRY_MS);
      };
    };
    connect();
    return () => {
      closed = true;
      clearTimeout(retry);
      socket.current?.close();
    };
  }, []);

  // O log só existe com a máquina conectada, então é pedido de novo quando ela volta.
  const wanted = JSON.stringify(targets.filter((t) => machines?.some((m) => m.id === t.machineId && m.online)));
  useEffect(() => {
    const available = JSON.parse(wanted) as LogTarget[];
    following.current = available.map(targetId);
    setLog([]);
    if (connected) send({ type: "logs", targets: available });
  }, [wanted, connected, send]);

  const act = useCallback(
    async (machineId: string, method: LinkAction, keys: string[]) => {
      const ids = keys.map((key) => targetId({ machineId, key }));
      const id = crypto.randomUUID?.() ?? String(Math.random());
      setBusy((old) => new Map([...old, ...ids.map((i) => [i, BUSY[method]] as const)]));
      try {
        return await new Promise<string[]>((resolve) => {
          pending.current.set(id, resolve);
          if (!send({ type: "action", id, machineId, method, keys })) resolve(["Sem conexão com o painel."]);
        });
      } finally {
        pending.current.delete(id);
        setBusy((old) => new Map([...old].filter(([i]) => !ids.includes(i))));
      }
    },
    [send],
  );

  return { machines, connected, issuesVersion, log, busy, act };
}

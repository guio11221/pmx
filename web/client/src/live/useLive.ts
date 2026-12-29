import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { LinkAction, LinkLogLine, LinkManage, RepoRequest } from "@pmx/link.ts";
import type { InsideRequest } from "@pmx/protocol.ts";
import { enter, liveProtocols } from "@/lib/api.ts";
import { targetId } from "@/lib/target.ts";
import { addBatches, type LogBatch } from "./logBuffer.ts";
import { MAX_LOGS, type LiveMessage, type LogTarget, type MachineInfo, type PageMessage } from "@web/api.ts";

/** Divididas entre os apps, para um que escreve muito não apagar o log dos outros. */
const MAX_LOG_LINES = 10_000;
/** Com muitos apps, chegam centenas de pedaços por segundo. Desenhar todos de uma vez, algumas vezes por segundo, parece ao vivo e não trava. */
const DRAW_MS = 120;
const RETRY_MS = 2000;
const BUSY: Record<LinkAction, string> = { start: "iniciando…", stop: "parando…", restart: "reiniciando…" };

/**
 * Uma linha de log com um número que não muda, para o React reaproveitar o que já desenhou.
 * `at`: quando chegou ou, em uma linha antiga, quando o PMX a viu ser escrita.
 */
export interface LogEntry extends LinkLogLine, LogTarget {
  id: number;
}

/** O que voltou de uma ação. `output` é o texto que o app devolveu, ou um perfil em JSON. */
export interface RunResult {
  errors: string[];
  output?: string;
}

export interface Live {
  /** Ausente até a primeira resposta. */
  machines?: MachineInfo[];
  connected: boolean;
  /** Muda quando os problemas mudam no servidor. */
  issuesVersion: number;
  log: LogEntry[];
  /** Os apps cujo log está chegando. */
  targets: LogTarget[];
  /** Ação em andamento, por "máquina projeto/app". */
  busy: ReadonlyMap<string, string>;
  act: (machineId: string, method: LinkAction, keys: string[]) => Promise<string[]>;
  /** Executa algo que o próprio app oferece. */
  run: (machineId: string, key: string, run: InsideRequest) => Promise<RunResult>;
  /** Configurações, processos e arquivos de log. */
  manage: (machineId: string, key: string, manage: LinkManage) => Promise<RunResult>;
  /** Confere ou sincroniza a pasta de um projeto. */
  repo: (machineId: string, root: string, request: RepoRequest) => Promise<RunResult>;
  /** Envia sem esperar resposta. */
  tell: (message: PageMessage) => boolean;
  /** Envia e espera a resposta com o mesmo id. */
  ask: (message: (id: string) => PageMessage) => Promise<RunResult>;
  /** Recebe o que vem dos terminais, sem passar pelo React: pode ser muita coisa. */
  listen: (listener: (message: TerminalNews) => void) => () => void;
}

export type TerminalNews = LiveMessage & { type: `terminal-${string}` };
const isTerminal = (message: LiveMessage): message is TerminalNews => message.type.startsWith("terminal-");

/** A conexão com o servidor: tudo o que a página mostra ao vivo chega por aqui. `follow` diz de quais apps trazer o log. */
export function useLive(follow: (machines: MachineInfo[]) => LogTarget[], onSignedOut: () => void): Live {
  const [machines, setMachines] = useState<MachineInfo[]>();
  const [connected, setConnected] = useState(true);
  const [issuesVersion, setIssuesVersion] = useState(0);
  const [log, setLog] = useState<LogEntry[]>([]);
  const [busy, setBusy] = useState<ReadonlyMap<string, string>>(new Map());
  const socket = useRef<WebSocket>(undefined);
  const pending = useRef(new Map<string, (result: RunResult) => void>());
  const terminalListeners = useRef(new Set<(message: TerminalNews) => void>());
  const nextId = useRef(0);
  const following = useRef<string[]>([]);
  const arrived = useRef<LogBatch[]>([]);
  const drawing = useRef<ReturnType<typeof setTimeout>>(undefined);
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
      const ws = new WebSocket(`${location.origin.replace(/^http/, "ws")}/live`, liveProtocols());
      socket.current = ws;
      ws.onopen = () => setConnected(true);
      ws.onmessage = ({ data }) => {
        const message = JSON.parse(data as string) as LiveMessage;
        if (isTerminal(message)) for (const listener of terminalListeners.current) listener(message);
        else if (message.type === "machines") setMachines(message.machines);
        else if (message.type === "machine") setMachines((old) => old?.map((m) => (m.id === message.machine.id ? message.machine : m)));
        else if (message.type === "result") pending.current.get(message.id)?.(message);
        else if (message.type === "issues") setIssuesVersion((n) => n + 1);
        else if (following.current.includes(targetId(message))) {
          const { machineId, key, reset } = message;
          const at = reset ? undefined : Date.now();
          const added = message.lines.map((line) => ({ ...line, machineId, key, at: at ?? line.at, id: nextId.current++ }));
          arrived.current.push({ machineId, key, reset, lines: added });
          drawing.current ??= setTimeout(() => {
            drawing.current = undefined;
            const batches = arrived.current.splice(0);
            const max = Math.floor(MAX_LOG_LINES / Math.max(1, following.current.length));
            if (batches.length) setLog((old) => addBatches(old, batches, max));
          }, DRAW_MS);
        }
      };
      ws.onclose = ({ code }) => {
        if (closed) return;
        setConnected(false);
        for (const resolve of pending.current.values()) resolve({ errors: ["A conexão caiu antes da resposta. Confira a situação do app."] });
        // 4401: o servidor encerrou este login, então a tela sai na hora.
        retry = setTimeout(renew, code === 4401 ? 0 : RETRY_MS);
      };
    };
    // O navegador não diz por que a conexão foi recusada, e a chave da tela pode ter vencido: pede outra antes de voltar.
    const renew = () => void enter().then(
      (session) => {
        if (closed) return;
        if (session.user) connect();
        else signedOut.current();
      },
      () => { if (!closed) retry = setTimeout(renew, RETRY_MS); },
    );
    connect();
    return () => {
      closed = true;
      clearTimeout(retry);
      socket.current?.close();
    };
  }, []);

  // O log só existe com a máquina conectada, então é pedido de novo quando ela volta.
  // Em ordem fixa, para uma lista igual em outra ordem não recomeçar o log.
  const wanted = JSON.stringify(follow(machines ?? []).filter((t) => machines?.some((m) => m.id === t.machineId && m.online))
    .map(({ machineId, key }) => ({ machineId, key })).sort((a, b) => (targetId(a) < targetId(b) ? -1 : 1)).slice(0, MAX_LOGS));
  const targets = useMemo(() => JSON.parse(wanted) as LogTarget[], [wanted]);
  useEffect(() => {
    following.current = targets.map(targetId);
    arrived.current = [];
    setLog([]);
    if (connected) send({ type: "logs", targets });
  }, [targets, connected, send]);

  const ask = useCallback(async (message: (id: string) => PageMessage): Promise<RunResult> => {
    const id = crypto.randomUUID?.() ?? String(Math.random());
    try {
      return await new Promise<RunResult>((resolve) => {
        pending.current.set(id, resolve);
        if (!send(message(id))) resolve({ errors: ["Sem conexão com o painel."] });
      });
    } finally {
      pending.current.delete(id);
    }
  }, [send]);

  const run = useCallback((machineId: string, key: string, request: InsideRequest) => ask((id) => ({ type: "run", id, machineId, key, run: request })), [ask]);

  const manage = useCallback((machineId: string, key: string, request: LinkManage) => ask((id) => ({ type: "manage", id, machineId, key, manage: request })), [ask]);

  const repo = useCallback((machineId: string, root: string, request: RepoRequest) => ask((id) => ({ type: "repo", id, machineId, root, request })), [ask]);

  const listen = useCallback((listener: (message: TerminalNews) => void) => {
    terminalListeners.current.add(listener);
    return () => terminalListeners.current.delete(listener);
  }, []);

  const act = useCallback(
    async (machineId: string, method: LinkAction, keys: string[]) => {
      const ids = keys.map((key) => targetId({ machineId, key }));
      setBusy((old) => new Map([...old, ...ids.map((i) => [i, BUSY[method]] as const)]));
      try {
        return (await ask((id) => ({ type: "action", id, machineId, method, keys }))).errors;
      } finally {
        setBusy((old) => new Map([...old].filter(([i]) => !ids.includes(i))));
      }
    },
    [ask],
  );

  return { machines, connected, issuesVersion, log, targets, busy, act, run, manage, repo, tell: send, ask, listen };
}

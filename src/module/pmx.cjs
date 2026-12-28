"use strict";
// Roda dentro de cada app Node iniciado pelo PMX, carregado pela variável NODE_OPTIONS.
//
// Mede o que só dá para ver de dentro (heap, event loop, HTTP), executa as ações que o app
// registrou e coleta perfis. É JavaScript puro, em CommonJS, porque roda na versão de Node do
// projeto, que pode ser antiga. Nada aqui pode derrubar, atrasar ou manter vivo o app.

const REPORT_MS = 5000;
const FIRST_REPORT_MS = 500;
const RETRY_MS = 3000;
/** As contas de HTTP cobrem o último minuto. */
const WINDOW = 60000 / REPORT_MS;
/** Tempos guardados por intervalo. Acima disso, uma amostra sorteada representa o resto. */
const MAX_TIMES = 500;
const LOOP_RESOLUTION_MS = 20;
/** O relógio do Windows avança em passos deste tamanho, então 20 ms viram dois passos. */
const TICK_MS = 15.625;
const MAX_BACKLOG = 1024 * 1024;
const MAX_OUTPUT = 20000;
const PROFILE_MS = 10000;
/** npm, yarn e afins só iniciam o app: medi-los confundiria. */
const LAUNCHERS = /[\\/](npm|npx|yarn|yarnpkg|pnpm|pnpx|corepack)(-cli)?\.[cm]?js$/i;

const key = process.env.PMX_APP;
const pipe = process.env.PMX_PIPE;

function start() {
  const net = require("net");
  const { performance, monitorEventLoopDelay } = require("perf_hooks");

  const metrics = new Map();
  const actions = new Map();
  const http = watchHttp();
  const loop = monitorEventLoopDelay({ resolution: LOOP_RESOLUTION_MS });
  loop.enable();
  let usage = performance.eventLoopUtilization && performance.eventLoopUtilization();
  let socket;
  let profiling = false;

  globalThis.pmx = {
    /** Um número ou texto do app no painel. `read` é o valor ou uma função que o devolve. */
    metric(name, read, unit) {
      metrics.set(String(name), { read, unit });
    },
    /** Um botão no painel. O que `run` devolver aparece para quem clicou. */
    action(name, run) {
      if (typeof run !== "function") throw new TypeError("pmx.action espera uma função");
      actions.set(String(name), run);
    },
  };

  function send(message) {
    if (socket && !socket.connecting && socket.writable) socket.write(JSON.stringify(message) + "\n");
  }

  function readMetrics() {
    const result = [];
    for (const [name, { read, unit }] of metrics) {
      try {
        const value = typeof read === "function" ? read() : read;
        if (typeof value === "number" ? Number.isFinite(value) : typeof value === "string") result.push({ name, value, unit });
      } catch {
        // Uma métrica com defeito some do painel, sem levar as outras.
      }
    }
    return result;
  }

  function report() {
    http.next();
    if (!socket || socket.writableLength > MAX_BACKLOG) return;
    const { heapUsed, heapTotal } = process.memoryUsage();
    // A medição inclui o próprio intervalo entre duas leituras, que o relógio do Windows arredonda.
    const delay = (ns) => {
      const ms = Number.isFinite(ns) ? ns / 1e6 : 0;
      const late = ms - (ms >= 2 * TICK_MS ? 2 * TICK_MS : LOOP_RESOLUTION_MS);
      return late > TICK_MS + 0.5 ? late : 0; // Menos que um avanço não se distingue de ruído.
    };
    let loopUse;
    if (usage) {
      const now = performance.eventLoopUtilization();
      loopUse = performance.eventLoopUtilization(now, usage).utilization;
      usage = now;
    }
    send({
      type: "report",
      heapUsedBytes: heapUsed,
      heapTotalBytes: heapTotal,
      loopDelayMs: delay(loop.percentile(50)),
      loopDelayP95Ms: delay(loop.percentile(95)),
      loopUse,
      handles: process.getActiveResourcesInfo ? process.getActiveResourcesInfo().length : undefined,
      http: http.read(),
      metrics: readMetrics(),
      actions: [...actions.keys()],
    });
    loop.reset();
  }

  function connect() {
    let buffer = "";
    socket = net.connect(pipe);
    socket.unref(); // O app termina quando quiser.
    socket.setEncoding("utf8");
    socket.on("connect", () => {
      send({ type: "hello", app: key, pid: process.pid, node: process.version });
      report();
    });
    socket.on("data", (data) => {
      buffer += data;
      const lines = buffer.split("\n");
      buffer = lines.pop();
      for (const line of lines) receive(line);
    });
    socket.on("error", () => {}); // O daemon não está no ar: tenta de novo depois do "close".
    socket.on("close", () => {
      socket = undefined;
      setTimeout(connect, RETRY_MS).unref();
    });
  }

  function receive(line) {
    let request;
    try {
      request = JSON.parse(line);
    } catch {
      return;
    }
    Promise.resolve()
      .then(() => (request.type === "profile" ? profile(request.kind) : runAction(request.name)))
      .then((output) => send({ type: "result", id: request.id, output }))
      .catch((e) => send({ type: "result", id: request.id, error: String((e && e.message) || e) }));
  }

  async function runAction(name) {
    const run = actions.get(name);
    if (!run) throw new Error(`O app não tem a ação "${name}".`);
    const result = await run();
    if (result === undefined) return "";
    const text = typeof result === "string" ? result : JSON.stringify(result, null, 2);
    return String(text).slice(0, MAX_OUTPUT);
  }

  async function profile(kind) {
    if (profiling) throw new Error("Já há uma coleta em andamento neste app.");
    profiling = true;
    const { Session } = require("inspector");
    const session = new Session();
    const post = (method, params) => new Promise((resolve, reject) => session.post(method, params, (e, r) => (e ? reject(new Error(e.message)) : resolve(r))));
    const wait = () => new Promise((resolve) => setTimeout(resolve, PROFILE_MS));
    try {
      session.connect();
      if (kind === "memory") {
        await post("HeapProfiler.enable");
        await post("HeapProfiler.startSampling", { samplingInterval: 4096 });
        await wait();
        return JSON.stringify((await post("HeapProfiler.stopSampling")).profile);
      }
      await post("Profiler.enable");
      await post("Profiler.start");
      await wait();
      return JSON.stringify((await post("Profiler.stop")).profile);
    } finally {
      session.disconnect();
      profiling = false;
    }
  }

  setInterval(report, REPORT_MS).unref();
  // Uma folga para os processos que só passam, e para o app registrar as métricas dele.
  setTimeout(connect, FIRST_REPORT_MS).unref();
}

/** Conta os pedidos que os servidores HTTP deste processo respondem. */
function watchHttp() {
  const channels = require("diagnostics_channel");
  const started = new WeakMap();
  const empty = () => ({ count: 0, failures: 0, times: [] });
  let current = empty();
  let past = [];
  let seen = false;

  const onStart = ({ request }) => {
    seen = true;
    started.set(request, process.hrtime());
  };
  const onFinish = ({ request, response }) => {
    const at = started.get(request);
    // Uma transmissão contínua dura o quanto a pessoa ficar na página: não é demora.
    if (!at || String(response.getHeader("content-type")).startsWith("text/event-stream")) return;
    const [seconds, nanos] = process.hrtime(at);
    const ms = seconds * 1000 + nanos / 1e6;
    current.count++;
    if (response.statusCode >= 500) current.failures++;
    if (current.times.length < MAX_TIMES) current.times.push(ms);
    else {
      const place = Math.floor(Math.random() * current.count);
      if (place < MAX_TIMES) current.times[place] = ms;
    }
  };
  // O Node só avisa de pedidos a partir da versão 18. Nas anteriores, não há dados de HTTP.
  const start = channels.channel("http.server.request.start");
  const finish = channels.channel("http.server.response.finish");
  start.subscribe(onStart);
  finish.subscribe(onFinish);

  return {
    // Sem referência, o Node descarta os canais, e as medições param.
    channels: [start, finish],
    next() {
      past.push(current);
      if (past.length > WINDOW) past.shift();
      current = empty();
    },
    read() {
      if (!seen) return undefined;
      const all = past;
      const times = [].concat(...all.map((p) => p.times)).sort((a, b) => a - b);
      const at = (share) => (times.length ? times[Math.min(times.length - 1, Math.floor(times.length * share))] : undefined);
      const sum = (field) => all.reduce((total, p) => total + p[field], 0);
      return { perMinute: sum("count"), failuresPerMinute: sum("failures"), p50Ms: at(0.5), p95Ms: at(0.95) };
    },
  };
}

try {
  if (key && pipe && !globalThis.pmx && !LAUNCHERS.test(process.argv[1] || "") && require("worker_threads").isMainThread) start();
} catch {
  // Um Node antigo demais ou um ambiente diferente: o app segue sem as métricas.
}

import { FILE_PART_BYTES, MAX_EDIT_BYTES, MAX_KEPT_BACKUPS, type FileRequest } from "../../../src/shared/link.ts";
import type { BackupSchedule, DatabaseRequest, LinkApp, LinkCommit, LinkDatabase, LinkIssue, LinkLogLine, LinkManage, LinkProject, LinkRepo, LinkSetup, LinkSystem, LinkTerminal, ProjectRequest, RepoProblem, RepoQuestion, RepoRelease, RepoRequest, RepoSync, SetupApp, SyncOptions } from "../../../src/shared/link.ts";
import type { AppEvent, AppInside, AppSettings, HttpUsage, InsideRequest } from "../../../src/shared/protocol.ts";

/**
 * Confere o que vem de uma máquina antes de guardar e repassar. Quem tem um token pode enviar
 * qualquer coisa, e isso não pode quebrar a página nem encher o banco.
 */

const STATUSES = ["online", "restarting", "stopped", "finished", "errored"] as const;
const HEALTH = ["starting", "healthy", "unhealthy"] as const;
const EVENT_TYPES = ["started", "resumed", "stopped", "finished", "crashed", "gave-up", "failed", "unhealthy", "healthy"] as const;
const MAX_APPS = 500;
const MAX_ITEMS = 1000;
const MAX_TEXT = 2000;
const MAX_LOG_TEXT = 20_000;
/** Métricas e ações que um app pode publicar. */
const MAX_CUSTOM = 60;
const MAX_NAME = 80;
const MAX_DISKS = 20;
const MAX_DATABASES = 100;
const MAX_COMMITS = 20;
const MAX_STEPS = 40;
const STEP_STATUSES = ["waiting", "running", "done", "skipped", "failed"] as const;
const STAGES: Array<LinkSetup["stage"]> = ["clone", "review", "install", "done"];
const PROBLEMS = ["auth", "network", "other"] as const;
const MAX_OUTPUT = 16 * 1024 * 1024;

type Fields = Record<string, unknown>;

export function readApps(value: unknown): LinkApp[] {
  const seen = new Set<string>();
  return list(value, MAX_APPS).flatMap((app) => {
    const key = readKey(app.key);
    const status = oneOf(STATUSES, app.status);
    if (!key || !status || seen.has(key)) return [];
    seen.add(key);
    return [{
      id: number(app.id),
      key,
      status,
      ports: (Array.isArray(app.ports) ? app.ports : []).slice(0, 50).map(number),
      cpuPercent: number(app.cpuPercent),
      memoryBytes: number(app.memoryBytes),
      startedAt: optional(app.startedAt, number),
      restarts: number(app.restarts),
      health: oneOf(HEALTH, app.health),
      error: optional(app.error, text),
      command: optional(app.command, text),
      cwd: optional(app.cwd, text),
      maxMemoryBytes: optional(app.maxMemoryBytes, number),
      peakMemoryBytes: number(app.peakMemoryBytes),
      processes: list(app.processes, MAX_ITEMS).map((p) => ({
        pid: number(p.pid), name: text(p.name), memoryBytes: number(p.memoryBytes),
        parentPid: optional(p.parentPid, number), cpuPercent: optional(p.cpuPercent, number), startedAt: optional(p.startedAt, number),
      })),
      samples: list(app.samples, MAX_ITEMS).map((s) => ({ at: number(s.at), cpuPercent: number(s.cpuPercent), memoryBytes: number(s.memoryBytes) })),
      inside: readInside(app.inside),
      settings: readSettings(app.settings),
    }];
  });
}

function readInside(value: unknown): AppInside | undefined {
  const [inside] = list([value], 1);
  return inside && {
    pid: number(inside.pid),
    node: text(inside.node),
    heapUsedBytes: number(inside.heapUsedBytes),
    heapTotalBytes: number(inside.heapTotalBytes),
    loopDelayMs: number(inside.loopDelayMs),
    loopDelayP95Ms: number(inside.loopDelayP95Ms),
    loopUse: optional(inside.loopUse, number),
    handles: optional(inside.handles, number),
    http: readHttp(inside.http),
    metrics: list(inside.metrics, MAX_CUSTOM).map((m) => ({
      name: clean(m.name, MAX_NAME),
      value: typeof m.value === "number" ? (Number.isFinite(m.value) ? m.value : 0) : clean(m.value, 200),
      unit: optional(m.unit, (unit) => clean(unit, 20)),
    })),
    actions: (Array.isArray(inside.actions) ? inside.actions : []).slice(0, MAX_CUSTOM).filter((name) => typeof name === "string" && name.length <= MAX_NAME),
    samples: list(inside.samples, MAX_ITEMS).map((s) => ({
      at: number(s.at),
      heapUsedBytes: number(s.heapUsedBytes),
      loopDelayMs: number(s.loopDelayMs),
      perMinute: optional(s.perMinute, number),
      p95Ms: optional(s.p95Ms, number),
    })),
  };
}

function readHttp(value: unknown): HttpUsage | undefined {
  const [http] = list([value], 1);
  return http && { perMinute: number(http.perMinute), failuresPerMinute: number(http.failuresPerMinute), p50Ms: optional(http.p50Ms, number), p95Ms: optional(http.p95Ms, number) };
}

/** O que uma página pede a um app. */
export function readRun(value: unknown): InsideRequest | undefined {
  const [run] = list([value], 1);
  if (run?.type === "action" && typeof run.name === "string" && run.name.length <= MAX_NAME) return { type: "action", name: run.name };
  if (run?.type === "profile" && (run.kind === "cpu" || run.kind === "memory")) return { type: "profile", kind: run.kind };
  return undefined;
}

function readSettings(value: unknown): AppSettings | undefined {
  const [settings] = list([value], 1);
  const field = (item: unknown) => (typeof item === "string" && item ? text(item) : undefined);
  return settings && {
    autorestart: settings.autorestart !== false,
    metrics: settings.metrics !== false,
    port: optional(settings.port, number),
    health: field(settings.health),
    maxMemory: field(settings.maxMemory),
    restartAt: field(settings.restartAt),
  };
}

/** O que uma página pede sobre um app. Os valores das configurações são conferidos pela máquina. */
export function readManage(value: unknown): LinkManage | undefined {
  const [manage] = list([value], 1);
  switch (manage?.type) {
    case "reset":
    case "clear-logs":
    case "log-files":
    case "log-limits": return { type: manage.type };
    case "delete-log": return { type: "delete-log", name: clean(manage.name, 300) };
    case "set-log-limits": {
      const [limits] = list([manage.limits], 1);
      // Os intervalos são conferidos pela máquina.
      return limits && { type: "set-log-limits", limits: { megabytes: number(limits.megabytes), copies: number(limits.copies), days: number(limits.days) } };
    }
    case "kill-process": return Number.isInteger(manage.pid) ? { type: "kill-process", pid: number(manage.pid) } : undefined;
    case "settings": {
      const settings = readSettings(manage.settings);
      return settings && { type: "settings", settings };
    }
    case "search-logs": {
      const query = clean(manage.query, 200).trim();
      return query ? { type: "search-logs", query, onlyErrors: manage.onlyErrors === true, skip: Math.floor(number(manage.skip)) } : undefined;
    }
    case "read-log": return { type: "read-log", name: clean(manage.name, 300), offset: Math.floor(number(manage.offset)) };
    default: return undefined;
  }
}

/** Devolve um texto só se ele couber inteiro: um arquivo ou um caminho cortado seria outro. */
const whole = (value: unknown, max: number): string | undefined => (typeof value === "string" && value.length <= max ? value : undefined);
const MAX_PATH = 4096;

/** Mais que isso não cabe em um comando do Windows. */
const MAX_GIT_FILES = 300;

export function readFileRequest(value: unknown): FileRequest | undefined {
  const [request] = list([value], 1);
  const path = whole(request?.path, MAX_PATH);
  if (!request || path === undefined || path.includes("\0") || (!path && !["list", "find", "search"].includes(String(request.type)))) return undefined;
  const offset = number(request.offset);
  if (!Number.isSafeInteger(offset)) return undefined;
  switch (request.type) {
    case "list":
    case "read":
    case "backups":
    case "find":
    case "create-folder":
    case "delete": return { type: request.type, path };
    case "search": {
      const query = whole(request.query, 300);
      return query?.trim() && !/[\r\n]/.test(query) ? { type: "search", path, query, matchCase: request.matchCase === true, wholeWord: request.wholeWord === true } : undefined;
    }
    case "read-backup": return { type: "read-backup", path, at: Math.floor(number(request.at)) };
    case "download": return { type: "download", path, offset };
    case "rename": {
      const name = whole(request.name, 255);
      return name && !/[/\\\0]/.test(name) ? { type: "rename", path, name } : undefined;
    }
    case "copy": {
      const name = whole(request.name, 255);
      return name && !/[/\\\0]/.test(name) ? { type: "copy", path, name } : undefined;
    }
    case "move": {
      const folder = whole(request.folder, MAX_PATH);
      return folder && !folder.includes("\0") ? { type: "move", path, folder } : undefined;
    }
    case "git-status":
    case "git-original": return { type: request.type, path };
    case "git-discard":
    case "git-commit": {
      const names = Array.isArray(request.files) ? request.files : [];
      const files = names.map((name) => whole(name, MAX_PATH));
      const message = whole(request.message, 5000)?.trim();
      if (!files.length || files.length > MAX_GIT_FILES || !files.every((name) => name !== undefined && name !== "" && !name.includes("\0"))) return undefined;
      if (request.type === "git-discard") return { type: "git-discard", path, files: files as string[] };
      return message && !message.includes("\0") ? { type: "git-commit", path, files: files as string[], message } : undefined;
    }
    case "write": {
      const content = whole(request.content, MAX_EDIT_BYTES);
      const version = whole(request.version, 100);
      // Uma versão estranha não pode virar "sem versão", que cria um arquivo.
      return content === undefined || (request.version !== undefined && version === undefined) ? undefined : { type: "write", path, content, version };
    }
    case "upload": {
      const data = whole(request.data, Math.ceil(FILE_PART_BYTES / 3) * 4);
      return data === undefined ? undefined : { type: "upload", path, offset, data, last: request.last === true, replace: request.replace === true };
    }
    default: return undefined;
  }
}

export function readOutput(value: unknown): string | undefined {
  return optional(value, (output) => clean(output, MAX_OUTPUT));
}

export function readEvents(value: unknown): AppEvent[] {
  return list(value, MAX_ITEMS).flatMap((event) => {
    const app = readKey(event.app);
    const type = oneOf(EVENT_TYPES, event.type);
    const at = number(event.at);
    // O banco só aceita datas até certo ponto, e um relógio maluco não pode parar a gravação.
    return app && type && at > 0 && at < 4e12 ? [{ app, type, at, detail: optional(event.detail, text) }] : [];
  });
}

export function readSystem(value: unknown): LinkSystem | undefined {
  const [system] = list([value], 1);
  return system && {
    cpuPercent: number(system.cpuPercent),
    memoryBytes: number(system.memoryBytes),
    totalMemoryBytes: number(system.totalMemoryBytes),
    cores: number(system.cores),
    cpuModel: text(system.cpuModel),
    os: text(system.os),
    node: text(system.node),
    uptimeMs: number(system.uptimeMs),
    disks: optional(system.disks, (disks) => list(disks, MAX_DISKS).map((d) => ({ name: text(d.name), usedBytes: number(d.usedBytes), totalBytes: number(d.totalBytes) }))),
  };
}

export function readRepos(value: unknown): LinkRepo[] {
  return list(value, MAX_APPS).flatMap((repo) => {
    const root = text(repo.root);
    if (!root) return [];
    return [{
      root,
      apps: (Array.isArray(repo.apps) ? repo.apps : []).slice(0, MAX_APPS).flatMap((key) => readKey(key) ?? []),
      branch: text(repo.branch),
      url: text(repo.url),
      ahead: number(repo.ahead),
      behind: number(repo.behind),
      changed: number(repo.changed),
      incoming: readCommits(repo.incoming),
      outgoing: readCommits(repo.outgoing),
      checkedAt: optional(repo.checkedAt, number),
      problem: readProblem(repo.problem),
      user: clean(repo.user, 200),
      savedAnswers: repo.savedAnswers === true,
      unfinished: repo.unfinished === true,
      release: readRelease(repo.release),
      sync: readSync(repo.sync),
    }];
  });
}

function readSync(value: unknown): RepoSync | undefined {
  const [sync] = list([value], 1);
  return sync && {
    startedAt: number(sync.startedAt),
    finishedAt: optional(sync.finishedAt, number),
    fetchOnly: sync.fetchOnly === true,
    undo: sync.undo === true,
    question: readQuestion(sync.question),
    steps: list(sync.steps, MAX_STEPS).map((s) => ({ title: text(s.title), command: text(s.command), status: oneOf(STEP_STATUSES, s.status) ?? "waiting", output: clean(s.output, MAX_LOG_TEXT) })),
    problem: readProblem(sync.problem),
  };
}

const readSetupApp = (app: Fields): SetupApp => ({ name: clean(app.name, 200), command: text(app.command), cwd: optional(app.cwd, text) || undefined, port: optional(app.port, number) });

export const readProjects = (value: unknown): LinkProject[] => list(value, MAX_APPS).map((p) => ({ name: clean(p.name, 200), folder: text(p.folder) }));

/** O projeto que a máquina está criando. */
export function readSetup(value: unknown): LinkSetup | undefined {
  const [setup] = list([value], 1);
  const sync = readSync(setup?.sync);
  const stage = oneOf(STAGES, setup?.stage);
  if (!setup || !sync || !stage) return undefined;
  const [plan] = list([setup.plan], 1);
  return {
    id: clean(setup.id, 100), url: text(setup.url), folder: text(setup.folder), stage, sync,
    plan: plan && {
      name: clean(plan.name, 200),
      fromFile: plan.fromFile === true,
      apps: list(plan.apps, MAX_APPS).map(readSetupApp),
      install: plan.install === true,
      build: plan.build === true,
      envs: list(plan.envs, MAX_APPS).map((env) => ({ folder: text(env.folder), exists: env.exists === true, example: optional(env.example, (name) => clean(name, 255)) })),
    },
  };
}

const JOB_KINDS = ["backup", "restore"] as const;
const JOB_STEPS = ["waiting", "stop-apps", "backup", "restore", "finish"] as const;
const BACKUP_KINDS = ["auto", "manual", "before"] as const;
const DATABASE_ID = /^[0-9a-f]{16}$/;
const BACKUP_FILE = /^\d{13}-(auto|manual|before)\.dump$/;

/** Os bancos que os apps usam. */
export function readDatabases(value: unknown): LinkDatabase[] {
  return list(value, MAX_DATABASES).flatMap((db): LinkDatabase[] => {
    const id = clean(db.id, 100);
    if (!DATABASE_ID.test(id)) return [];
    const [job] = list([db.job], 1);
    const [last] = list([db.last], 1);
    return [{
      id, name: clean(db.name, 200), host: clean(db.host, 300), port: number(db.port),
      user: optional(db.user, (user) => clean(user, 200)), file: optional(db.file, text),
      apps: (Array.isArray(db.apps) ? db.apps : []).slice(0, MAX_APPS).flatMap((key) => readKey(key) ?? []),
      bytes: optional(db.bytes, number), major: optional(db.major, number), problem: optional(db.problem, text),
      schedule: readSchedule(db.schedule),
      last: last && { kind: oneOf(JOB_KINDS, last.kind) ?? "backup", auto: last.auto === true, at: number(last.at), ms: number(last.ms), problem: optional(last.problem, text), retrying: last.retrying === true || undefined },
      job: job && { kind: oneOf(JOB_KINDS, job.kind) ?? "backup", startedAt: number(job.startedAt), step: oneOf(JOB_STEPS, job.step) ?? "waiting", bytes: optional(job.bytes, number) },
      folder: text(db.folder),
      backups: list(db.backups, MAX_ITEMS).flatMap((b) => {
        const kind = oneOf(BACKUP_KINDS, b.kind);
        const file = clean(b.file, 100);
        return kind && BACKUP_FILE.test(file) ? [{ file, kind, at: number(b.at), bytes: number(b.bytes) }] : [];
      }),
    }];
  });
}

function readSchedule(value: unknown): BackupSchedule | undefined {
  const [schedule] = list([value], 1);
  if (!schedule || typeof schedule.time !== "string" || !/^([01]\d|2[0-3]):[0-5]\d$/.test(schedule.time)) return undefined;
  const { time, keep } = schedule;
  return Number.isInteger(keep) && Number(keep) >= 1 && Number(keep) <= MAX_KEPT_BACKUPS ? { time, keep: Number(keep) } : undefined;
}

/** O que uma página pede sobre um banco. A máquina confere de novo. */
export function readDatabaseRequest(value: unknown): DatabaseRequest | undefined {
  const [request] = list([value], 1);
  if (!request || typeof request.id !== "string" || !DATABASE_ID.test(request.id)) return undefined;
  const { id, file } = request;
  const isFile = typeof file === "string" && BACKUP_FILE.test(file);
  switch (request.type) {
    case "overview":
    case "backup":
    case "cancel": return { type: request.type, id };
    case "restore": return isFile ? { type: "restore", id, file, stopApps: request.stopApps !== false } : undefined;
    case "delete-backup": return isFile ? { type: "delete-backup", id, file } : undefined;
    case "schedule": {
      const schedule = readSchedule(request.schedule);
      // Um horário errado não pode virar "sem backup".
      return request.schedule === undefined || schedule ? { type: "schedule", id, schedule } : undefined;
    }
    case "end-connection": return Number.isInteger(request.pid) && Number.isInteger(request.since) ? { type: "end-connection", id, pid: Number(request.pid), since: Number(request.since) } : undefined;
    default: return undefined;
  }
}

/** O que uma página pede sobre um projeto inteiro. A máquina confere de novo. */
export function readProjectRequest(value: unknown): ProjectRequest | undefined {
  const [request] = list([value], 1);
  if (!request) return undefined;
  const id = clean(request.id, 100);
  switch (request.type) {
    case "clone": {
      const [url, folder, branch] = [whole(request.url, MAX_TEXT), whole(request.folder, MAX_PATH), whole(request.branch, 255)];
      if (!url || !folder || /[\0\r\n]/.test(url + folder + (branch ?? "")) || (request.branch !== undefined && !branch)) return undefined;
      return { type: "clone", url, folder, branch };
    }
    case "install": {
      const apps = list(request.apps, MAX_APPS).map(readSetupApp);
      // Um comando cortado seria outro comando.
      if (apps.some((app) => app.command.length >= MAX_TEXT)) return undefined;
      return id ? { type: "install", id, name: clean(request.name, 200), apps, install: request.install === true, build: request.build === true } : undefined;
    }
    case "answer": return readAnswer(request);
    case "cancel": return { type: "cancel" };
    case "close": return id ? { type: "close", id } : undefined;
    case "remove": {
      const [project, folder] = [whole(request.project, 200), whole(request.folder, MAX_PATH)];
      // Uma pasta estranha não pode virar "sem pasta", que é outro pedido.
      return project && /^[a-z0-9_-]+$/.test(project) && (request.folder === undefined || folder) ? { type: "remove", project, folder } : undefined;
    }
    default: return undefined;
  }
}

const readCommits = (value: unknown): LinkCommit[] =>
  list(value, MAX_COMMITS).map((c) => ({ id: clean(c.id, 40), title: text(c.title), author: clean(c.author, 200), at: number(c.at) }));

function readRelease(value: unknown): RepoRelease | undefined {
  const [release] = list([value], 1);
  const [from] = readCommits([release?.from]);
  const [to] = readCommits([release?.to]);
  const [at, undoneAt] = [number(release?.at), optional(release?.undoneAt, number)];
  // Como nos eventos: o banco não aceita qualquer data.
  if (!release || !from || !to || ![at, undoneAt ?? at].every((time) => time > 0 && time < 4e12)) return undefined;
  return { from, to, at, undoneAt, fromBranch: optional(release.fromBranch, text), done: release.done === true, held: release.held === true };
}

function readProblem(value: unknown): RepoProblem | undefined {
  const [problem] = list([value], 1);
  return problem && { kind: oneOf(PROBLEMS, problem.kind) ?? "other", text: text(problem.text) };
}

function readQuestion(value: unknown): RepoQuestion | undefined {
  const [question] = list([value], 1);
  return question && { id: clean(question.id, 100), text: text(question.text), secret: question.secret !== false };
}

/** O que uma página pede sobre um repositório. */
export function readRepoRequest(value: unknown): RepoRequest | undefined {
  const [request] = list([value], 1);
  switch (request?.type) {
    case "check":
    case "connect":
    case "cancel":
    case "forget": return { type: request.type };
    case "branches": return { type: "branches" };
    case "switch": {
      const branch = whole(request.branch, 255);
      const options = readSyncOptions(request.options);
      return branch && options && !/[\0\s]/.test(branch) ? { type: "switch", branch, options } : undefined;
    }
    case "answer": return readAnswer(request);
    case "undo": return { type: "undo", stash: request.stash === true };
    case "sync": {
      const options = readSyncOptions(request.options);
      return options && { type: "sync", options };
    }
    default: return undefined;
  }
}

function readSyncOptions(value: unknown): SyncOptions | undefined {
  const [options] = list([value], 1);
  return options && { stash: options.stash === true, push: options.push === true, install: options.install === true, build: options.build === true, restart: options.restart === true };
}

function readAnswer(request: Fields): (RepoRequest & ProjectRequest & { type: "answer" }) | undefined {
  const [id, value] = [clean(request.id, 100), clean(request.value, MAX_TEXT)];
  // O Git lê uma linha: o que viesse depois dela seria outra coisa.
  return id && value && !/[\r\n]/.test(value) ? { type: "answer", id, value, remember: request.remember === true } : undefined;
}

export function readIssues(value: unknown): LinkIssue[] {
  return list(value, 100).flatMap((issue) => {
    const app = readKey(issue.app);
    const title = text(issue.title).slice(0, 500).trim();
    if (!app || !title) return [];
    return [{
      app,
      title,
      count: Math.min(1e6, Math.max(1, Math.round(number(issue.count)))),
      source: optional(issue.source, text),
      stack: clean(issue.stack, MAX_LOG_TEXT),
      before: (Array.isArray(issue.before) ? issue.before : []).slice(-20).map(text),
    }];
  });
}

export function readLogLines(value: unknown): LinkLogLine[] {
  return list(value, 5000).map((line) => ({ source: line.source === "error" ? "error" : "out", text: clean(line.text, MAX_LOG_TEXT), at: optional(line.at, number) || undefined }));
}

/** A pasta onde um terminal abre. Uma que não existe não é problema: o servidor usa a do usuário. */
export const readFolder = (value: unknown): string | undefined => (typeof value === "string" && value && value.length <= 4096 && !/[\0\r\n]/.test(value) ? value : undefined);

export function readTerminal(value: unknown): LinkTerminal | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  const { enabled, user, files, projects, databases, logs, ide, editor } = value as Fields;
  return { enabled: enabled === true, user: text(user), files: files === true, projects: projects === true, databases: databases === true, logs: logs === true, ide: ide === true, editor: editor === true };
}

export function readKey(value: unknown): string | undefined {
  return typeof value === "string" && /^[a-z0-9_-]{1,200}\/[a-z0-9_-]{1,200}$/.test(value) ? value : undefined;
}

export function text(value: unknown): string {
  return clean(value, MAX_TEXT);
}

/** O Postgres não aceita o caractere nulo. */
function clean(value: unknown, max: number): string {
  return typeof value === "string" ? value.replaceAll("\0", "").slice(0, max) : "";
}

export function number(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) ? Math.min(Math.max(0, value), Number.MAX_SAFE_INTEGER) : 0;
}

function optional<T>(value: unknown, read: (value: unknown) => T): T | undefined {
  return value === undefined || value === null ? undefined : read(value);
}

function oneOf<T extends string>(options: readonly T[], value: unknown): T | undefined {
  return options.find((option) => option === value);
}

function list(value: unknown, max: number): Fields[] {
  return Array.isArray(value) ? value.slice(-max).filter((item): item is Fields => typeof item === "object" && item !== null) : [];
}

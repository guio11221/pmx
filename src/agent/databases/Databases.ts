import type { ChildProcess } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { ProjectRepository } from "../../config/ProjectRepository.ts";
import type { BackupKind, BackupSchedule, DatabaseJob, DatabaseRequest, DatabaseResult, LinkAction, LinkDatabase } from "../../shared/link.ts";
import { JsonFile } from "../../storage/JsonFile.ts";
import { paths } from "../../storage/paths.ts";
import { BackupFiles } from "./BackupFiles.ts";
import { findDatabases, type FoundDatabase } from "./findDatabases.ts";
import { endConnection, readOverview, readSize } from "./overview.ts";
import { restore } from "./restore.ts";
import { explain, findTools, finish, open, pickTools } from "./tools.ts";

const FIND_MS = 20_000;
const SIZE_MS = 10 * 60_000;
const CLOCK_MS = 30_000;
/** Ao ligar o servidor, o PostgreSQL pode demorar mais que o PMX para ficar pronto. */
const RETRY_MS = 10 * 60_000;
const MAX_TRIES = 3;
/** Um disco cheio derruba o servidor inteiro, inclusive o próprio banco. */
const FREE_BYTES = 512 * 1024 * 1024;

interface Job extends DatabaseJob {
  auto: boolean;
  child?: ChildProcess;
  cancelled?: boolean;
}

/** O que o PMX guarda de cada banco. Sem a senha, que continua só no .env. */
interface Saved {
  name: string;
  host: string;
  port: number;
  schedule?: BackupSchedule;
  /** Desde quando o horário vale. */
  since?: number;
  /** O último horário atendido, e quantas vezes foi tentado. */
  due?: number;
  tries?: number;
  triedAt?: number;
  last?: DatabaseResult;
  /** Apps parados por uma restauração, que precisam voltar mesmo se o PMX reiniciar no meio. */
  stopped?: string[];
}

export interface AppControl {
  act: (method: LinkAction, keys: string[]) => Promise<string[]>;
  /** Os que estão no ar. */
  running: () => string[];
}

/** Os bancos dos apps desta máquina: como estão, os backups e a restauração. */
export class Databases {
  private readonly file = new JsonFile(paths.databases);
  private readonly apps: AppControl;
  private readonly onProgress: () => void;
  private readonly saved: Record<string, Saved> = {};
  private found: FoundDatabase[] = [];
  private foundAt = 0;
  private readonly sizes = new Map<string, { at: number; bytes?: number; major?: number; problem?: string }>();
  private readonly jobs = new Map<string, Job>();
  /** Um de cada vez, para vários bancos no mesmo horário não pesarem juntos. */
  private queue = Promise.resolve();
  private timer: NodeJS.Timeout | undefined;
  private recovered = false;

  constructor(apps: AppControl, onProgress: () => void) {
    this.apps = apps;
    this.onProgress = onProgress;
    try {
      Object.assign(this.saved, this.file.read());
    } catch (e) {
      console.error(e); // Sem os horários, mas o resto do agente funciona.
    }
  }

  /** Passa a cumprir os horários. */
  start(): void {
    if (fs.existsSync(paths.databaseBackups)) for (const id of fs.readdirSync(paths.databaseBackups)) filesOf(id).clean();
    this.timer = setInterval(() => this.checkSchedules(), CLOCK_MS);
    this.checkSchedules();
  }

  /** O agente vai sair. Um backup pela metade é descartado, e uma restauração é desfeita pelo PostgreSQL. */
  close(): void {
    clearInterval(this.timer);
    for (const job of this.jobs.values()) {
      job.cancelled = true;
      job.child?.kill();
    }
  }

  /** Para o painel. Nunca leva a senha. */
  read(): LinkDatabase[] {
    this.find();
    this.recover();
    void this.refreshSizes();
    const known = this.found.map(({ id, name, host, port, user, apps, file }) => ({ id, name, host, port, user, apps, file }));
    // Um banco que saiu do .env continua na lista enquanto tiver backups.
    const gone = Object.entries(this.saved).filter(([id]) => !known.some((db) => db.id === id)).map(([id, { name, host, port }]) => ({ id, name, host, port, apps: [] })).filter(({ id }) => filesOf(id).list().length);
    return [...known, ...gone].map((db) => {
      const { schedule, last } = this.saved[db.id] ?? {};
      const { bytes, major, problem } = this.sizes.get(db.id) ?? {};
      const job = this.jobs.get(db.id);
      const files = filesOf(db.id);
      return {
        ...db, bytes, major, problem, schedule, last, folder: files.folder, backups: files.list(),
        job: job && { kind: job.kind, startedAt: job.startedAt, step: job.step, bytes: job.step === "restore" ? undefined : files.partBytes },
      };
    });
  }

  /** Devolve o que o pedido lê, em JSON. O andamento de um backup vai na lista. */
  async handle(request: DatabaseRequest): Promise<{ errors: string[]; output?: string }> {
    const { id } = request;
    switch (request.type) {
      case "delete-backup": {
        if (this.jobs.has(id)) throw new Error(BUSY);
        filesOf(this.saved[id] ? id : this.get(id).id).remove(request.file);
        return { errors: [] };
      }
      case "cancel": {
        const job = this.jobs.get(id);
        if (!job) throw new Error("Não há nada em andamento neste banco.");
        if (job.step === "finish") throw new Error("Já terminou de restaurar, e não dá mais para interromper.");
        job.cancelled = true;
        job.child?.kill();
        if (job.auto) this.save(this.get(id), { tries: 0 }); // Quem interrompeu não quer que ele volte daqui a pouco.
        return { errors: [] };
      }
      case "overview": {
        const overview = await readOverview(this.get(id));
        this.sizes.set(id, { at: Date.now(), bytes: overview.bytes, major: parseInt(overview.version, 10) });
        return { errors: [], output: JSON.stringify(overview) };
      }
      case "end-connection": return endConnection(this.get(id), request.pid, request.since).then(() => ({ errors: [] }));
      case "schedule": {
        const db = this.get(id);
        // Conta a partir de agora: ligar às 10h não faz o das 3h na mesma hora.
        this.save(db, { schedule: request.schedule, since: Date.now(), due: undefined, tries: undefined, triedAt: undefined });
        filesOf(id).rotate(request.schedule?.keep);
        return { errors: [] };
      }
      case "backup": {
        const db = this.get(id);
        this.run(db, "backup", "manual", () => this.dump(db, "manual"));
        return { errors: [] };
      }
      case "restore": {
        const db = this.get(id);
        const dump = filesOf(id).find(request.file);
        this.run(db, "restore", "manual", () => this.restore(db, dump, request.stopApps));
        return { errors: [] };
      }
    }
  }

  /** Faz o que está no horário. */
  checkSchedules(now = Date.now()): void {
    this.find();
    for (const db of this.found) {
      const { schedule, since = 0, due, tries = 0, triedAt = 0 } = this.saved[db.id] ?? {};
      if (!schedule || this.jobs.has(db.id)) continue;
      const current = lastTime(schedule.time, now);
      if (current <= since) continue;
      const again = due === current;
      if (again && (tries === 0 || tries >= MAX_TRIES || now - triedAt < RETRY_MS)) continue;
      const count = again ? tries + 1 : 1;
      this.save(db, { due: current, tries: count, triedAt: now });
      this.run(db, "backup", "auto", async () => {
        await this.dump(db, "auto");
        this.save(db, { tries: 0 });
      }, count < MAX_TRIES);
    }
  }

  /** Espera a vez e guarda o resultado. `retries`: se falhar, ainda vai tentar de novo. */
  private run(db: FoundDatabase, kind: DatabaseJob["kind"], by: BackupKind, work: () => Promise<void>, retries = false): void {
    if (this.jobs.has(db.id)) throw new Error(BUSY);
    const job: Job = { kind, auto: by === "auto", startedAt: Date.now(), step: "waiting" };
    this.jobs.set(db.id, job);
    this.queue = this.queue.then(async () => {
      let problem: string | undefined;
      try {
        if (job.cancelled) throw new Error();
        job.startedAt = Date.now();
        await work();
      } catch (e) {
        problem = job.cancelled ? "Interrompido." : (e as NodeJS.ErrnoException).code === "ENOSPC" ? "O disco do servidor está cheio." : (e as Error).message;
      }
      this.jobs.delete(db.id);
      this.save(db, { last: { kind, auto: by === "auto", at: Date.now(), ms: Date.now() - job.startedAt, problem, retrying: (problem !== undefined && retries && !job.cancelled) || undefined } });
      this.onProgress();
    }).catch(console.error);
    this.onProgress();
  }

  private step(db: FoundDatabase, step: DatabaseJob["step"], child?: ChildProcess): void {
    const job = this.jobs.get(db.id)!;
    if (job.cancelled) {
      child?.kill();
      throw new Error("Interrompido.");
    }
    Object.assign(job, { step, child });
    this.onProgress();
  }

  private async dump(db: FoundDatabase, kind: BackupKind, inUse?: string): Promise<void> {
    this.step(db, "backup");
    const files = filesOf(db.id);
    const tools = await findTools();
    const { major, bytes } = await readSize(db);
    await assertSpace(files, bytes);
    await files.add(kind, async (file) => {
      const child = open(pickTools(tools, major), "pg_dump", ["--format=custom", "--no-password", "--lock-wait-timeout=60s", `--file=${file}`], db);
      const done = finish(child);
      this.step(db, "backup", child);
      const { ok, errors } = await done;
      if (!ok) throw new Error(explain(errors, db));
    });
    files.rotate(this.saved[db.id]?.schedule?.keep, inUse);
  }

  private async restore(db: FoundDatabase, dump: string, stopApps: boolean): Promise<void> {
    const tools = await findTools();
    const { major } = await readSize(db);
    const fit = pickTools(tools, major);
    const running = stopApps ? db.apps.filter((key) => this.apps.running().includes(key)) : [];
    if (running.length) {
      this.step(db, "stop-apps");
      this.save(db, { stopped: running }); // Antes de parar: se o PMX cair aqui, eles voltam.
    }
    try {
      if (running.length) {
        const errors = await this.apps.act("stop", running);
        if (errors.length) throw new Error(errors.join("\n"));
      }
      // Com os apps parados, para o backup de antes ter tudo. Se ele falhar, nada é apagado.
      await this.dump(db, "before", dump);
      this.step(db, "restore");
      await restore(fit, db, major, dump, (child) => this.step(db, "restore", child));
    } finally {
      Object.assign(this.jobs.get(db.id)!, { step: "finish", child: undefined });
      this.onProgress();
      if (running.length) await this.startAgain(db);
    }
    // Sem isto, as consultas ficam lentas até o PostgreSQL medir as tabelas novas.
    const analyze = open(fit, "psql", ["-X", "-q", "-w", "-c", "ANALYZE"], db);
    await finish(analyze, { timeoutMs: RETRY_MS });
  }

  private async startAgain(db: Pick<FoundDatabase, "id" | "name" | "host" | "port">): Promise<void> {
    const errors = await this.apps.act("start", this.saved[db.id]!.stopped!);
    this.save(db, { stopped: undefined });
    if (errors.length) throw new Error(`Os apps não voltaram: ${errors.join("\n")}`);
  }

  /** O PMX reiniciou no meio de uma restauração: os apps que ela parou voltam. */
  private recover(): void {
    if (this.recovered) return;
    this.recovered = true;
    for (const [id, saved] of Object.entries(this.saved)) {
      if (!saved.stopped) continue;
      this.save({ id, ...saved }, { last: { kind: "restore", auto: false, at: Date.now(), ms: 0, problem: "O PMX reiniciou no meio, e o banco continua como estava antes." } });
      void this.startAgain({ id, ...saved }).catch(console.error);
    }
  }

  private get(id: string): FoundDatabase {
    this.find(true);
    const db = this.found.find((d) => d.id === id);
    if (!db) throw new Error("Nenhum app deste servidor usa mais este banco.");
    return db;
  }

  private find(now = false): void {
    if (!now && Date.now() - this.foundAt < FIND_MS) return;
    this.foundAt = Date.now();
    try {
      this.found = findDatabases(new ProjectRepository(paths.config).list());
    } catch {
      // Uma configuração quebrada já aparece em outro lugar. Vale a última lista.
    }
  }

  private async refreshSizes(): Promise<void> {
    for (const db of this.found) {
      if (Date.now() - (this.sizes.get(db.id)?.at ?? 0) < SIZE_MS) continue;
      this.sizes.set(db.id, { ...this.sizes.get(db.id), at: Date.now() });
      await readSize(db).then((size) => this.sizes.set(db.id, { at: Date.now(), ...size }), (e: Error) => this.sizes.set(db.id, { at: Date.now(), problem: e.message }));
      this.onProgress();
    }
  }

  private save({ id, name, host, port }: Pick<FoundDatabase, "id" | "name" | "host" | "port">, part: Partial<Saved>): void {
    this.saved[id] = { ...this.saved[id], name, host, port, ...part };
    this.file.write(this.saved);
  }
}

const BUSY = "Já há algo em andamento neste banco. Espere terminar.";
const filesOf = (id: string): BackupFiles => new BackupFiles(path.join(paths.databaseBackups, id));

/** A última vez que o relógio passou deste horário. */
export function lastTime(time: string, now: number): number {
  const [hour, minute] = time.split(":").map(Number) as [number, number];
  const at = new Date(now);
  at.setHours(hour, minute, 0, 0);
  if (at.getTime() > now) at.setDate(at.getDate() - 1);
  return at.getTime();
}

/** O último backup diz quanto o próximo ocupa. Sem um, o tamanho do banco é o pior caso. */
async function assertSpace(files: BackupFiles, databaseBytes: number): Promise<void> {
  const last = files.list()[0]?.bytes;
  const need = (last === undefined ? databaseBytes : last * 1.3) + FREE_BYTES;
  const { bavail, bsize } = await fs.promises.statfs(paths.home);
  if (bavail * bsize < need) throw new Error("O disco do servidor não tem espaço para mais um backup. Apague os antigos ou libere espaço.");
}

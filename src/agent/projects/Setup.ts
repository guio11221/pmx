import { randomUUID } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { DaemonClient } from "../../cli/DaemonClient.ts";
import { ProjectDetector, uniqueName } from "../../cli/init/ProjectDetector.ts";
import { appKey, nameFromFolder, parseName } from "../../config/names.ts";
import { isObject, parseApps } from "../../config/parseApps.ts";
import { isSameFolder, ProjectRepository } from "../../config/ProjectRepository.ts";
import { PROJECT_FILE, type Project } from "../../config/types.ts";
import type { LinkSetup, ProjectRequest, SetupApp, SetupPlan } from "../../shared/link.ts";
import type { DaemonReply, DaemonRequest } from "../../shared/protocol.ts";
import { readRepoAddress } from "../../shared/repoAddress.ts";
import { JsonFile } from "../../storage/JsonFile.ts";
import { paths } from "../../storage/paths.ts";
import type { AnswerStore } from "../git/AnswerStore.ts";
import { isInside, packagesOf, scriptsOf } from "../git/packages.ts";
import { publicUrl } from "../git/remote.ts";
import type { RunResult } from "../git/run.ts";
import { adder, failure, StepRunner, TRANSFER_MS } from "../git/StepRunner.ts";

const EXAMPLES = [".env.example", ".env.sample", ".env.dist", "env.example"];
const MAX_APPS = 30;

/** Um projeto novo: baixa, mostra o que achou e, com o que a pessoa confirmar, instala e inicia. */
export class Setup extends StepRunner {
  private readonly client: DaemonClient;
  private readonly id = randomUUID();
  private readonly url: string;
  private readonly root: string;
  private readonly branch: string | undefined;
  private stage: LinkSetup["stage"] = "clone";
  private plan: SetupPlan | undefined;
  /** Uma tentativa anterior já o cadastrou, e a seguinte pode trocar o que ela gravou. */
  private registered: string | undefined;

  constructor(client: DaemonClient, answers: AnswerStore, onChange: () => void, { url, folder, branch }: ProjectRequest & { type: "clone" }) {
    super(answers, onChange);
    this.client = client;
    const address = readRepoAddress(url);
    this.url = address.url;
    this.root = readFolder(folder);
    if (branch !== undefined && !/^[\w][\w./+#@-]*$/.test(branch)) throw new Error("O nome do ramo não é válido.");
    this.branch = branch;
    const owner = listProjects().find((p) => isSameFolder(p.path, this.root));
    if (owner) throw new Error(`Esta pasta já é do projeto ${owner.name}. Escolha outra.`);
  }

  protected get folder(): string {
    return path.dirname(this.root);
  }

  protected get address(): string {
    return publicUrl(this.url);
  }

  protected async settle(): Promise<void> {}

  protected scriptProblem(command: string): string {
    return command.startsWith("pmx ") ? "O projeto está cadastrado, mas nem todos os apps ficaram de pé. Veja o motivo acima, corrija e tente de novo." : `"${command}" não deu certo. Veja o motivo acima, corrija e tente de novo.`;
  }

  view(): LinkSetup {
    return { id: this.id, url: this.address, folder: this.root, stage: this.stage, sync: this.sync!, plan: this.plan };
  }

  clone(): void {
    this.begin({ startedAt: Date.now(), fetchOnly: false, steps: [] }, async (sync) => {
      const step = adder(sync)("Baixar o projeto", `git clone ${this.branch ? `--branch ${this.branch} ` : ""}${this.url} ${this.root}`);
      if (await this.isHere()) step.status = "skipped";
      else {
        await fs.promises.mkdir(this.folder, { recursive: true });
        const args = ["clone", "--progress", ...(this.branch ? [`--branch=${this.branch}`] : []), "--", this.url, this.root];
        await this.step(step, (onOutput) => this.gitOnline(args, TRANSFER_MS, this.asker(sync), onOutput));
      }
      this.plan = readPlan(this.root);
      this.stage = "review";
    });
  }

  /** Volta na hora, com o que estiver errado no pedido. */
  install(request: ProjectRequest & { type: "install" }): string | undefined {
    if (this.syncing) return "Este projeto já está sendo criado.";
    if (!this.plan || this.stage === "done") return "Não há o que instalar.";
    // O pmx.json pode ter sido corrigido depois da primeira leitura.
    const plan = readPlan(this.root);
    const name = plan.fromFile ? plan.name : parseName(request.name);
    const apps = plan.fromFile ? plan.apps : this.readApps(request.apps);
    if (/^\d+$/.test(name)) return "O nome do projeto não pode ser só um número.";
    const taken = listProjects().find((p) => p.name === name);
    if (taken && !isSameFolder(taken.path, this.root)) return `Já existe um projeto ${name} neste servidor, em ${taken.path}. Escolha outro nome.`;
    this.plan = { ...plan, name, apps };
    this.stage = "install";
    this.begin({ startedAt: Date.now(), fetchOnly: false, steps: [] }, async (sync) => {
      const add = adder(sync);
      const steps = this.scriptSteps(add, this.root, packagesOf(apps.map((app) => path.resolve(this.root, app.cwd ?? ".")), this.root), request);
      const start = add("Cadastrar e iniciar", `pmx start ${apps.map((app) => appKey(name, app.name)).join(" ")}`);
      for (const step of steps) await step();
      await this.step(start, () => this.register(name, apps, plan.fromFile));
      this.stage = "done";
    });
    return undefined;
  }

  /** Só o que o PMX já aceitaria, e sem sair da pasta do projeto. */
  private readApps(apps: SetupApp[]): SetupApp[] {
    if (!apps.length) throw new Error("Informe pelo menos um app.");
    if (apps.length > MAX_APPS) throw new Error(`São no máximo ${MAX_APPS} apps por vez.`);
    const known = parseApps(Object.fromEntries(apps.map(({ name, command, cwd, port }) => [name, withoutEmpty({ command, cwd, port })])), "Projeto novo");
    if (known.size !== apps.length) throw new Error("Há dois apps com o mesmo nome.");
    return [...known].map(([name, { command, cwd, port }]) => {
      const place = path.resolve(this.root, cwd ?? ".");
      if (!isInside(place, this.root) || !fs.statSync(place, { throwIfNoEntry: false })?.isDirectory()) throw new Error(`A pasta "${cwd}" do app ${name} não existe no projeto.`);
      return { name, command, cwd, port };
    });
  }

  private async register(name: string, apps: SetupApp[], fromFile: boolean): Promise<RunResult> {
    const env = process.env as Record<string, string>;
    // O que uma tentativa anterior deixou: a pessoa pode ter mudado o nome, os apps ou uma porta.
    if (this.registered !== undefined) {
      const old = await this.ask({ method: "delete", cwd: paths.home, targets: [this.registered] });
      if (old.errors.length) return said(old.errors);
      this.registered = undefined;
    }
    if (!fromFile) {
      for (const { name: app, ...config } of apps) {
        await this.ask({ method: "add", cwd: this.root, project: name, name: app, app: withoutEmpty(config) });
        this.registered = name;
      }
    }
    // Sem alvo, a partir da pasta: é assim que o PMX cadastra um pmx.json.
    const reply = await this.ask({ method: "start", env, ...(fromFile ? { cwd: this.root, targets: [] } : { cwd: paths.home, targets: apps.map((app) => appKey(name, app.name)) }) })
      .finally(() => { if (listProjects().some((p) => p.name === name && isSameFolder(p.path, this.root))) this.registered = name; });
    // O "start" espera um instante e já diz quem caiu ao iniciar.
    const fallen = reply.apps.filter((app) => app.status === "errored" || app.status === "restarting").map((app) => `${app.key}: ${app.error ?? "caiu logo ao iniciar"}. Veja os logs dele.`);
    return said([...reply.errors, ...fallen], reply.apps.map((app) => `${app.key}: ${app.status === "online" ? "rodando" : "iniciado"}`));
  }

  private async ask(request: DaemonRequest): Promise<DaemonReply> {
    const reply = await this.client.requestIfRunning(request);
    if (!reply) throw failure("O PMX não está rodando neste servidor. Abra o terminal, rode pmx list e tente de novo.");
    // Um pedido recusado por inteiro vem só com o erro.
    if (request.method === "add" && reply.errors.length) throw failure(reply.errors.join("\n"));
    return reply;
  }

  /** O repositório já está na pasta, de uma tentativa que parou depois do clone. */
  private async isHere(): Promise<boolean> {
    const stat = fs.statSync(this.root, { throwIfNoEntry: false });
    if (!stat || (stat.isDirectory() && !fs.readdirSync(this.root).length)) return false;
    if (stat.isDirectory() && fs.existsSync(path.join(this.root, ".git"))) {
      // O que está gravado: o "remote get-url" já troca os apelidos que a máquina tiver.
      const { ok, stdout } = await this.git(["config", "--get", "remote.origin.url"], undefined, { cwd: this.root });
      if (ok && publicUrl(stdout.trim()).toLowerCase() === this.address.toLowerCase()) {
        const current = (await this.git(["rev-parse", "--abbrev-ref", "HEAD"], undefined, { cwd: this.root })).stdout.trim();
        if (this.branch && this.branch !== current) throw failure(`Esta pasta já tem o repositório, no ramo ${current}. Escolha outra, ou deixe o ramo em branco e troque depois.`);
        return true;
      }
    }
    throw failure("Já existe algo nesta pasta, e não é este repositório. Escolha outra.");
  }
}

const listProjects = (): Project[] => new ProjectRepository(paths.config).list();
const said = (errors: string[], lines: string[] = []): RunResult => ({ ok: !errors.length, stdout: "", output: [...errors, ...lines].join("\n") });

function readFolder(typed: string): string {
  const folder = typed.trim().replace(/^~(?=[/\\]|$)/, () => os.homedir());
  if (!path.isAbsolute(folder)) throw new Error("O caminho da pasta precisa ser completo, como /srv/loja.");
  const root = path.resolve(folder);
  if (path.dirname(root) === root || isSameFolder(root, os.homedir())) throw new Error("Escolha uma pasta só para o projeto.");
  return root;
}

/** Olha os arquivos, sem executar nada. */
function readPlan(root: string): SetupPlan {
  const file = path.join(root, PROJECT_FILE);
  const raw = fs.existsSync(file) ? new JsonFile(file).read() : undefined;
  if (raw !== undefined && !isObject(raw)) throw failure(`${file}: deve ser um objeto`);
  const folderName = nameFromFolder(path.basename(root));
  const apps: SetupApp[] = raw
    ? [...parseApps(raw.apps, file)].map(([name, { command, cwd, port }]) => ({ name, command, cwd, port }))
    : new ProjectDetector(root, true).detect().slice(0, MAX_APPS).map(({ name, app: { command, cwd, port } }) => ({ name, command, cwd, port }));
  // Um nome escolhido no arquivo é o que o PMX vai usar. O da pasta pode mudar para não repetir.
  const name = raw ? parseName(typeof raw.name === "string" ? raw.name : folderName) : uniqueName(folderName, new Set(listProjects().filter((p) => !isSameFolder(p.path, root)).map((p) => p.name)));
  const folders = [...new Set(apps.length ? apps.map((app) => path.resolve(root, app.cwd ?? ".")) : [root])];
  const packages = packagesOf(folders, root);
  return {
    name, apps,
    fromFile: raw !== undefined,
    install: packages.length > 0,
    build: packages.some((folder) => scriptsOf(folder).build !== undefined),
    envs: folders.map((folder) => ({ folder, exists: fs.existsSync(path.join(folder, ".env")), example: EXAMPLES.find((name) => fs.existsSync(path.join(folder, name))) })),
  };
}

const withoutEmpty = <T extends object>(fields: T): T => Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined && value !== "")) as T;

import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { MAX_EDIT_BYTES, FILE_PART_BYTES, type FileContent, type FileEntry, type FileList, type FileRequest, type FileSearchRequest, type GitRequest } from "../../shared/link.ts";
import { BackupStore } from "./BackupStore.ts";
import { GitFiles } from "./GitFiles.ts";
import { assertRemovable, realOf } from "./protect.ts";
import { findFiles, searchFiles } from "./search.ts";

/** Percorrem muitos arquivos ou esperam o Git, então não podem parar o agente enquanto trabalham. */
type SlowRequest = FileSearchRequest | GitRequest | (FileRequest & { type: "find" });
const isGit = (request: FileRequest): request is GitRequest => request.type.startsWith("git-");
const isSlow = (request: FileRequest): request is SlowRequest => request.type === "find" || request.type === "search" || isGit(request);
const NOT_ENABLED = "O acesso aos arquivos não foi liberado neste servidor. Rode nele: pmx link --terminal";

const MAX_ENTRIES = 3000;
/** Um envio que parou no meio não deixa o pedaço dele para sempre. */
const UPLOAD_IDLE_MS = 2 * 60_000;

interface Upload {
  temp: string;
  bytes: number;
  timer: NodeJS.Timeout;
}

/**
 * Os arquivos da máquina pelo painel. Quem grava um arquivo pode fazer qualquer coisa que o
 * terminal faria, então os dois dependem da mesma permissão, dada com "pmx link --terminal".
 */
export class Files {
  private readonly enabled: boolean;
  private readonly appFolders: () => string[];
  private readonly backups = new BackupStore();
  private readonly git = new GitFiles(this.backups);
  private searches = 0;
  private readonly uploads = new Map<string, Upload>();

  /** `appFolders`: as pastas onde os apps rodam. */
  constructor(enabled: boolean, appFolders: () => string[]) {
    this.enabled = enabled;
    this.appFolders = appFolders;
  }

  async answer(request: FileRequest): Promise<{ errors: string[]; output?: string }> {
    if (!isSlow(request)) return this.handle(request);
    if (!this.enabled) return { errors: [NOT_ENABLED] };
    try {
      const root = absolute(request.path);
      if (isGit(request)) {
        const result = await this.git.run({ ...request, path: root });
        return { errors: [], output: result === undefined ? undefined : JSON.stringify(result) };
      }
      if (request.type === "find") return { errors: [], output: JSON.stringify(await findFiles(root)) };
      // Uma busca nova encerra a que ainda corre: quem digita só quer a última.
      const turn = ++this.searches;
      return { errors: [], output: JSON.stringify(await searchFiles(root, request, () => turn !== this.searches)) };
    } catch (e) {
      return { errors: [explain(e as NodeJS.ErrnoException)] };
    }
  }

  /** Devolve o que o pedido lê, em JSON. */
  handle(request: Exclude<FileRequest, SlowRequest>): { errors: string[]; output?: string } {
    if (!this.enabled) return { errors: [NOT_ENABLED] };
    try {
      const result = this.run(request);
      return { errors: [], output: result === undefined ? undefined : JSON.stringify(result) };
    } catch (e) {
      return { errors: [explain(e as NodeJS.ErrnoException)] };
    }
  }

  /** O agente vai sair. */
  close(): void {
    for (const file of [...this.uploads.keys()]) this.dropUpload(file);
  }

  private run(request: Exclude<FileRequest, SlowRequest>): unknown {
    const target = absolute(request.path);
    switch (request.type) {
      case "list": return list(target);
      case "read": return this.read(target);
      case "write": return this.write(target, request.content, request.version);
      case "backups": return this.backups.list(realOf(target));
      case "read-backup": return decode(this.backups.read(realOf(target), request.at));
      case "create-folder": return void fs.mkdirSync(target);
      case "rename": return this.rename(target, request.name);
      case "move": return this.move(target, path.join(absolute(request.folder), path.basename(target)));
      case "copy": return copy(target, request.name);
      case "delete": return this.remove(target);
      case "download": return readPart(target, request.offset);
      case "upload": return this.upload(target, request);
    }
  }

  private read(file: string): FileContent {
    const stat = fs.statSync(file);
    if (!stat.isFile()) throw new Error("Isto não é um arquivo comum.");
    if (stat.size > MAX_EDIT_BYTES) throw new Error(`O arquivo tem mais de ${MAX_EDIT_BYTES / 1024 / 1024} MB. Baixe-o para ver.`);
    const data = fs.readFileSync(file);
    return { content: decode(data), version: versionOf(data) };
  }

  /** Grava por cima, e não em um arquivo novo: o dono, as permissões e os links continuam os mesmos. */
  private write(file: string, content: string, version: string | undefined): { version: string } {
    const data = Buffer.from(content);
    if (data.length > MAX_EDIT_BYTES) throw new Error(`O arquivo passaria de ${MAX_EDIT_BYTES / 1024 / 1024} MB.`);
    if (version === undefined) {
      // Um .env novo já nasce fechado para os outros usuários.
      fs.writeFileSync(file, data, { flag: "wx", mode: path.basename(file).startsWith(".env") ? 0o600 : 0o644 });
      return { version: versionOf(data) };
    }
    const old = fs.readFileSync(file);
    if (versionOf(old) !== version) throw new Error("O arquivo mudou no servidor depois que você abriu. Abra de novo para ver a versão atual.");
    if (!old.equals(data)) {
      this.backups.add(realOf(file), old); // Antes: com o disco cheio, falha aqui, e o arquivo continua inteiro.
      fs.writeFileSync(file, data);
    }
    return { version: versionOf(data) };
  }

  private rename(from: string, name: string): void {
    this.move(from, beside(from, name));
  }

  private move(from: string, to: string): void {
    assertRemovable(from, this.appFolders());
    const inside = path.relative(from, to);
    if (inside && !inside.startsWith("..") && !path.isAbsolute(inside)) throw new Error("Uma pasta não pode ir para dentro dela mesma.");
    // No Windows, mudar só as maiúsculas acha o próprio arquivo.
    if (fs.existsSync(to) && to.toLowerCase() !== from.toLowerCase()) throw new Error("Já existe algo com esse nome.");
    fs.renameSync(from, to);
  }

  private remove(target: string): void {
    assertRemovable(target, this.appFolders());
    // O force faria um arquivo que não existe parecer apagado.
    fs.lstatSync(target);
    fs.rmSync(target, { recursive: true, maxRetries: 3 });
  }

  /** Um pedaço de cada vez, em um arquivo ao lado. Ele só toma o lugar do outro quando está inteiro. */
  private upload(file: string, { offset, data, last, replace }: FileRequest & { type: "upload" }): void {
    if (offset === 0) {
      this.dropUpload(file);
      const old = fs.statSync(file, { throwIfNoEntry: false });
      if (old && (!replace || !old.isFile())) throw new Error("Já existe algo com esse nome.");
      const temp = `${realOf(file)}.${process.pid}.pmx-envio`;
      fs.writeFileSync(temp, "", { flag: "wx", mode: old ? old.mode & 0o777 : 0o644 });
      this.uploads.set(file, { temp, bytes: 0, timer: setTimeout(() => {}, 0) });
    }
    const upload = this.uploads.get(file);
    if (!upload || upload.bytes !== offset) throw new Error("O envio foi interrompido. Envie o arquivo de novo.");
    clearTimeout(upload.timer);
    try {
      const part = Buffer.from(data, "base64");
      fs.appendFileSync(upload.temp, part);
      upload.bytes += part.length;
      if (!last) {
        upload.timer = setTimeout(() => this.dropUpload(file), UPLOAD_IDLE_MS);
        return;
      }
      const target = realOf(file);
      const old = fs.statSync(target, { throwIfNoEntry: false });
      if (old && process.platform !== "win32") fs.chownSync(upload.temp, old.uid, old.gid);
      fs.renameSync(upload.temp, target);
      this.uploads.delete(file);
    } catch (e) {
      this.dropUpload(file);
      throw e;
    }
  }

  private dropUpload(file: string): void {
    const upload = this.uploads.get(file);
    if (!upload) return;
    clearTimeout(upload.timer);
    this.uploads.delete(file);
    fs.rmSync(upload.temp, { force: true });
  }
}

/** Um nome novo na mesma pasta. */
function beside(file: string, name: string): string {
  if (!name || name === "." || name === ".." || /[/\\]/.test(name)) throw new Error("O nome não pode ter barras.");
  return path.join(path.dirname(file), name);
}

function copy(file: string, name: string): void {
  if (!fs.statSync(file).isFile()) throw new Error("Só dá para duplicar arquivos.");
  fs.copyFileSync(file, beside(file, name), fs.constants.COPYFILE_EXCL);
}

function absolute(target: string): string {
  if (target && !path.isAbsolute(target)) throw new Error("O caminho precisa ser completo.");
  return path.resolve(target || os.homedir());
}

function list(folder: string): FileList {
  const names = fs.readdirSync(folder, { withFileTypes: true });
  const entries = names.slice(0, MAX_ENTRIES).map((item): FileEntry => {
    const link = item.isSymbolicLink() || undefined;
    // Sem permissão, ou um link para algo que não existe mais: aparece mesmo assim.
    const stat = attempt(() => fs.statSync(path.join(folder, item.name)));
    const kind = !stat ? "other" : stat.isDirectory() ? "folder" : stat.isFile() ? "file" : "other";
    return { name: item.name, kind, link, bytes: kind === "file" ? stat!.size : 0, changedAt: stat?.mtimeMs ?? 0 };
  });
  const parent = path.dirname(folder);
  return { path: folder, parent: parent === folder ? undefined : parent, separator: path.sep, entries, total: names.length };
}

function readPart(file: string, offset: number): { data: string; bytes: number } {
  const fd = fs.openSync(file, "r");
  try {
    const stat = fs.fstatSync(fd);
    if (!stat.isFile()) throw new Error("Só dá para baixar arquivos comuns.");
    const buffer = Buffer.alloc(FILE_PART_BYTES);
    const read = fs.readSync(fd, buffer, 0, FILE_PART_BYTES, offset);
    return { data: buffer.toString("base64", 0, read), bytes: stat.size };
  } finally {
    fs.closeSync(fd);
  }
}

/** Só texto em UTF-8: gravar de volta algo que não foi lido direito estragaria o arquivo. */
function decode(data: Buffer): string {
  const text = data.includes(0) ? undefined : attempt(() => new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(data));
  if (text === undefined) throw new Error("Este arquivo não é um texto em UTF-8. Baixe-o para ver.");
  return text;
}

const versionOf = (data: Buffer): string => createHash("sha256").update(data).digest("hex");

function attempt<T>(read: () => T): T | undefined {
  try {
    return read();
  } catch {
    return undefined;
  }
}

const PROBLEMS: Record<string, string> = {
  ENOENT: "Isto não existe mais no servidor.",
  EACCES: "O usuário do PMX não tem permissão para isto.",
  EPERM: "O servidor não permitiu. O arquivo pode ser do sistema ou estar em uso.",
  EBUSY: "Outro programa está usando este arquivo.",
  EEXIST: "Já existe algo com esse nome.",
  ENOTDIR: "Isto não é uma pasta.",
  EISDIR: "Isto é uma pasta, e não um arquivo.",
  ENOSPC: "O disco do servidor está cheio.",
  EXDEV: "A outra pasta fica em outro disco. Mova pelo terminal.",
  EROFS: "Este disco só permite leitura.",
};
const explain = (e: NodeJS.ErrnoException): string => (e.code && PROBLEMS[e.code]) || e.message;

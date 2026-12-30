import { spawn, spawnSync } from "node:child_process";
import path from "node:path";

// Fica rodando depois que a IDE fecha: node update.ts <PID da IDE> <instalador>

const WAIT_MS = 2 * 60_000;
const [pid, installer] = [Number(process.argv[2]), process.argv[3]!];
const program = process.execPath;
// Com o que veio da IDE, a nova abriria como se fosse este script.
const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !/^(ELECTRON|VSCODE)_/.test(name)));

const isOpen = (): boolean => {
  try {
    return process.kill(pid, 0);
  } catch {
    return false;
  }
};

// Quem desistiu de fechar, por ter algo a salvar, fica com a versão que tem.
for (const end = Date.now() + WAIT_MS; isOpen(); await new Promise((done) => setTimeout(done, 200))) if (Date.now() > end) process.exit(1);

const open = (file: string, args: string[]) => spawn(file, args, { cwd: path.dirname(installer), env, detached: true, stdio: "ignore" }).unref();
// Leva um ou dois minutos, então o instalador mostra o andamento.
if (process.platform === "win32") open(installer, ["--updated", "--force-run"]);
else {
  // O sistema pede a senha. Se a pessoa cancelar, a IDE volta como estava.
  spawnSync("pkexec", ["apt-get", "install", "-y", installer], { env, stdio: "ignore" });
  open(program, []);
}

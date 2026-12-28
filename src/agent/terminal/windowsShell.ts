import { spawn } from "node:child_process";
import { StringDecoder } from "node:string_decoder";
import { system32Path } from "../../system/system32.ts";
import { shellEnvironment } from "./environment.ts";
import type { Shell, ShellEvents, ShellSize } from "./Shell.ts";

const KILL_AFTER_MS = 6000;
const POWERSHELL = system32Path("WindowsPowerShell", "v1.0", "powershell.exe");

/**
 * Abre o shell no terminal do próprio Windows (ConPTY). No stdin vem um pedido por linha: "d" e o que foi
 * digitado, em base64, ou "r" e o tamanho novo. Quando o stdin fecha, ou seja, se o agente sair, ele encerra tudo.
 */
const HOST = `
using System;
using System.ComponentModel;
using System.IO;
using System.Runtime.InteropServices;
using System.Threading;
using Microsoft.Win32.SafeHandles;

public static class PmxTerminal {
  [StructLayout(LayoutKind.Sequential)] struct Size { public short X; public short Y; }
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)] struct StartupInfo {
    public int cb; public string reserved; public string desktop; public string title;
    public int x, y, xSize, ySize, xChars, yChars, fill, flags;
    public short show, reserved2; public IntPtr reserved3, input, output, error;
    public IntPtr attributes;
  }
  [StructLayout(LayoutKind.Sequential)] struct ProcessInfo { public IntPtr process, thread; public int processId, threadId; }

  [DllImport("kernel32.dll", SetLastError = true)] static extern bool CreatePipe(out SafeFileHandle read, out SafeFileHandle write, IntPtr security, int size);
  [DllImport("kernel32.dll")] static extern int CreatePseudoConsole(Size size, SafeFileHandle input, SafeFileHandle output, uint flags, out IntPtr console);
  [DllImport("kernel32.dll")] static extern int ResizePseudoConsole(IntPtr console, Size size);
  [DllImport("kernel32.dll")] static extern void ClosePseudoConsole(IntPtr console);
  [DllImport("kernel32.dll", SetLastError = true)] static extern bool InitializeProcThreadAttributeList(IntPtr list, int count, int flags, ref IntPtr size);
  [DllImport("kernel32.dll", SetLastError = true)] static extern bool UpdateProcThreadAttribute(IntPtr list, uint flags, IntPtr attribute, IntPtr value, IntPtr size, IntPtr previous, IntPtr returned);
  [DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Unicode)] static extern bool CreateProcessW(string name, string command, IntPtr processSecurity, IntPtr threadSecurity, bool inherit, uint flags, IntPtr environment, string folder, ref StartupInfo startup, out ProcessInfo info);
  [DllImport("kernel32.dll")] static extern uint WaitForSingleObject(IntPtr handle, uint ms);

  [DllImport("kernel32.dll")] static extern bool SetConsoleCtrlHandler(IntPtr handler, bool ignore);

  static IntPtr console;
  static bool closed;
  static readonly object gate = new object();

  static void Check(bool ok) { if (!ok) throw new Win32Exception(); }
  static void Close() { lock (gate) { if (closed) return; closed = true; } ClosePseudoConsole(console); }

  public static void Run(string command, short cols, short rows) {
    SafeFileHandle inputRead, inputWrite, outputRead, outputWrite;
    Check(CreatePipe(out inputRead, out inputWrite, IntPtr.Zero, 0));
    Check(CreatePipe(out outputRead, out outputWrite, IntPtr.Zero, 0));
    int result = CreatePseudoConsole(new Size { X = cols, Y = rows }, inputRead, outputWrite, 0, out console);
    if (result != 0) throw new Win32Exception(result);
    inputRead.Dispose();
    outputWrite.Dispose();

    IntPtr length = IntPtr.Zero;
    InitializeProcThreadAttributeList(IntPtr.Zero, 1, 0, ref length);
    StartupInfo startup = new StartupInfo();
    startup.cb = Marshal.SizeOf(typeof(StartupInfo));
    startup.flags = 0x100; // Sem isto, o shell herdaria os canais deste processo, e não os do terminal.
    startup.attributes = Marshal.AllocHGlobal(length);
    Check(InitializeProcThreadAttributeList(startup.attributes, 1, 0, ref length));
    Check(UpdateProcThreadAttribute(startup.attributes, 0, (IntPtr)0x20016, console, (IntPtr)IntPtr.Size, IntPtr.Zero, IntPtr.Zero));
    SetConsoleCtrlHandler(IntPtr.Zero, false); // Um processo de fundo ignora o Ctrl+C, e o shell herdaria isso.
    ProcessInfo shell;
    Check(CreateProcessW(null, command, IntPtr.Zero, IntPtr.Zero, false, 0x80000, IntPtr.Zero, null, ref startup, out shell));

    Thread reader = new Thread(() => Copy(new FileStream(outputRead, FileAccess.Read), Console.OpenStandardOutput()));
    reader.Start();
    Thread writer = new Thread(() => Listen(new FileStream(inputWrite, FileAccess.Write)));
    writer.IsBackground = true;
    writer.Start();
    WaitForSingleObject(shell.process, 0xFFFFFFFF);
    Close();
    reader.Join();
    Environment.Exit(0);
  }

  static void Copy(Stream from, Stream to) {
    byte[] buffer = new byte[65536];
    try {
      for (int count; (count = from.Read(buffer, 0, buffer.Length)) > 0;) { to.Write(buffer, 0, count); to.Flush(); }
    } catch (IOException) { }
  }

  static void Listen(Stream keyboard) {
    StreamReader requests = new StreamReader(Console.OpenStandardInput());
    try {
      for (string line; (line = requests.ReadLine()) != null;) {
        if (line.StartsWith("d")) {
          byte[] typed = Convert.FromBase64String(line.Substring(1));
          keyboard.Write(typed, 0, typed.Length);
          keyboard.Flush();
        } else if (line.StartsWith("r")) {
          string[] size = line.Substring(1).Split(',');
          lock (gate) { if (!closed) ResizePseudoConsole(console, new Size { X = short.Parse(size[0]), Y = short.Parse(size[1]) }); }
        }
      }
    } catch (IOException) { }
    Close();
  }
}
`;

export function openWindowsShell(cwd: string, { cols, rows }: ShellSize, { onData, onExit }: ShellEvents): Shell {
  const script = `$ErrorActionPreference = 'Stop'\nAdd-Type -TypeDefinition @'${HOST}'@\n[PmxTerminal]::Run('"${POWERSHELL}" -NoLogo', ${cols}, ${rows})`;
  const child = spawn(POWERSHELL, ["-NoLogo", "-NoProfile", "-NonInteractive", "-Command", script], { cwd, env: shellEnvironment(), windowsHide: true, stdio: ["pipe", "pipe", "pipe"] });
  const decoder = new StringDecoder("utf8");
  let opened = false;
  let problem = "";
  const ask = (line: string) => void child.stdin.write(`${line}\n`);

  child.stdout.on("data", (chunk: Buffer) => {
    opened = true;
    onData(decoder.write(chunk));
  });
  child.stderr.on("data", (chunk: Buffer) => (problem = (problem + chunk.toString()).slice(0, 2000)));
  child.on("error", (e) => (problem = e.message));
  child.on("close", () => onExit(opened ? undefined : `O Windows não abriu o terminal. ${problem.trim()}`.trim()));
  child.stdin.on("error", () => {}); // O shell pode sair com algo ainda por escrever.

  return {
    write: (data) => ask(`d${Buffer.from(data).toString("base64")}`),
    resize: (size) => ask(`r${size.cols},${size.rows}`),
    pause: () => void child.stdout.pause(),
    resume: () => void child.stdout.resume(),
    kill() {
      child.stdin.end();
      child.stdout.resume();
      setTimeout(() => child.kill(), KILL_AFTER_MS).unref();
    },
  };
}

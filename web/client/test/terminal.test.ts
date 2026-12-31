import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { isAnswer, pastedLines, withCtrl } from "../src/lib/terminal.ts";
import { chromeOf, contrast, lookFrom, programTitle, serverColor, shellPlace, THEMES, USUAL_LOOK } from "../src/lib/terminalLook.ts";

describe("terminal", () => {
  test("separa o que o emulador responde do que a pessoa digita", () => {
    for (const answer of ["\x1b[12;40R", "\x1b[?1;2c", "\x1b[>0;276;0c", "\x1b[0n", "\x1b[?2026;2$y", "\x1b[I", "\x1b[O", "\x1b]11;rgb:0f/17/20\x07"]) assert.ok(isAnswer(answer), JSON.stringify(answer));
    for (const typed of ["a", "\r", "\x03", "\x1b", "\x1b[A", "\x1b[1;5C", "\x1b[3~", "\x1bOP", "\x1b[200~ls\x1b[201~"]) assert.ok(!isAnswer(typed), JSON.stringify(typed));
  });

  test("só avisa de uma colagem que rodaria mais de um comando", () => {
    assert.deepEqual(pastedLines("ls -la"), []);
    assert.deepEqual(pastedLines("ls -la\n"), []);
    assert.deepEqual(pastedLines("cd /var\r\n\r\nrm x\r\n"), ["cd /var", "rm x"]);
  });

  test("o Ctrl do celular vale para uma letra, e não estraga o resto", () => {
    assert.deepEqual(["c", "D", "[", " "].map(withCtrl), ["\x03", "\x04", "\x1b", "\0"]);
    for (const same of ["\r", "\x1b[A", "ls", "é", "1"]) assert.equal(withCtrl(same), same);
  });
});

describe("aparência do terminal", () => {
  test("todo tema tem cores válidas, e o que fica em volta dá para ler", () => {
    for (const [id, theme] of Object.entries(THEMES)) {
      for (const color of [theme.background, theme.foreground, theme.accent, theme.selection, ...Object.values(theme.colors)]) assert.match(color, /^#[0-9a-f]{6}$/, id);
      const chrome = chromeOf(theme);
      for (const behind of ["--term", "--bar-back", "--panel"] as const) for (const text of ["--ink", "--ink-2"] as const) assert.ok(contrast(chrome[text]!, chrome[behind]!) >= 4.5, `${id}: ${text} em ${behind}, ${contrast(chrome[text]!, chrome[behind]!)}`);
      assert.ok(contrast(chrome["--ink"]!, chrome["--raised"]!) >= 4.5, `${id}: bloco`);
      assert.ok(contrast(chrome["--on-accent"]!, theme.accent) >= 4.5, `${id}: texto sobre a cor de destaque`);
      assert.ok(contrast(theme.foreground, theme.selection) >= 3, `${id}: selecionado`);
      for (let i = 0; i < 5; i++) assert.ok(contrast(serverColor(theme, i), theme.background) >= 3, `${id}: cor do servidor ${i}`);
    }
  });

  test("troca pelo normal o que foi guardado e não vale mais", () => {
    assert.deepEqual(lookFrom(null), USUAL_LOOK);
    assert.deepEqual(lookFrom({ theme: "toString", font: "x\", url(y)", fontSize: "9", spacing: 3, cursor: null, blink: 1 }), USUAL_LOOK);
    assert.deepEqual(lookFrom({ theme: "nord", fontSize: 99, blink: false }), { ...USUAL_LOOK, theme: "nord", fontSize: 22, blink: false });
  });

  test("o título do Windows vira só o nome do programa", () => {
    assert.equal(programTitle("C:\\WINDOWS\\System32\\WindowsPowerShell\\v1.0\\powershell.exe"), "PowerShell");
    assert.equal(programTitle("Administrador: C:\\Windows\\System32\\cmd.exe"), "cmd");
    for (const same of [undefined, "htop", "npm run dev"]) assert.equal(programTitle(same), same);
  });

  test("separa quem e onde do que o shell diz de si", () => {
    assert.deepEqual(shellPlace("root@loja: /var/www/minha loja"), { who: "root@loja", folder: "/var/www/minha loja" });
    for (const title of [undefined, "htop", "C:\\Windows\\System32\\cmd.exe", "vim: a@b"]) assert.equal(shellPlace(title), undefined);
  });
});

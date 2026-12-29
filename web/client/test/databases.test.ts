import assert from "node:assert/strict";
import { test } from "node:test";
import type { LinkDatabase } from "@pmx/link.ts";
import type { MachineInfo } from "@web/api.ts";
import "./aliases.ts";

const { backupName, backupState, describeResult, whyNoDatabases } = await import("../src/lib/databases.ts");

const HOUR = 3_600_000;
const NOW = 1_800_000_000_000;
const db = (part: Partial<LinkDatabase>) => ({ name: "loja", backups: [], ...part }) as unknown as LinkDatabase;
const copy = (kind: "auto" | "manual" | "before", hours: number) => ({ file: "x", kind, at: NOW - hours * HOUR, bytes: 1 });
const schedule = { time: "03:00", keep: 7 };

test("backup: a situação não esconde uma falha nem conta a cópia de antes de restaurar", () => {
  assert.deepEqual(backupState(db({}), NOW), { kind: "wait", text: "Sem backup" });
  assert.equal(backupState(db({ backups: [copy("before", 1)], schedule }), NOW).text, "Nenhum ainda");
  assert.equal(backupState(db({ backups: [copy("auto", 5)], schedule }), NOW).kind, "good");
  assert.match(backupState(db({ backups: [copy("manual", 5)] }), NOW).text, /sem horário$/);
  const last = { kind: "backup" as const, auto: true, at: NOW, ms: 1, problem: "disco cheio" };
  assert.equal(backupState(db({ backups: [copy("auto", 30)], schedule, last }), NOW).kind, "bad");
  assert.equal(backupState(db({ backups: [copy("auto", 30)], schedule, last: { ...last, retrying: true } }), NOW).kind, "good");
  assert.match(describeResult({ ...last, retrying: true }), /^O backup automático não deu certo: disco cheio .*de novo/);
});

test("backup: o arquivo baixado tem nome que qualquer sistema aceita", () => {
  assert.equal(backupName('loja/"x"', new Date(2026, 0, 5, 3, 7).getTime()), "loja-x- 2026-01-05 03-07.dump");
});

test("bancos: o que falta para usar", () => {
  const machine = (terminal?: object) => ({ online: true, terminal, access: { server: "full", projects: [] } }) as unknown as MachineInfo;
  assert.match(whyNoDatabases(machine({ enabled: true }))!.text, /versão anterior/);
  assert.match(whyNoDatabases(machine({ enabled: false, databases: true }))!.text, /não foi liberado/);
  assert.equal(whyNoDatabases(machine({ enabled: true, databases: true })), undefined);
});

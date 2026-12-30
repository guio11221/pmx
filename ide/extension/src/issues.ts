import type { IssueDetail, IssueInfo } from "../../../web/shared/api.ts";
import { nameOf } from "./apps.ts";
import { ownPlace } from "./codePlaces.ts";
import { dateTime, plural } from "./shared/format.ts";

/** Onde e quantas vezes: "api · src/pedido.js:5 · 14 vezes". */
export function describeIssue({ key, source, count }: IssueInfo, cwd: string | undefined): string {
  const place = ownPlace(source ?? "", cwd);
  return [nameOf(key), place && `${withoutFolder(place.path, cwd)}:${place.line}`, plural(count, "vez", "vezes")].filter(Boolean).join(" · ");
}

function withoutFolder(path: string, cwd = ""): string {
  const top = cwd.replace(/[\\/]$/, "");
  return top && path.startsWith(top) && /^[\\/]/.test(path.slice(top.length)) ? path.slice(top.length + 1) : path;
}

/** Tudo sobre um erro, em um texto que a IDE mostra como um log. */
export function issueText({ title, key, count, firstSeenAt, lastSeenAt, stack, before }: IssueDetail): string {
  const parts = [`${title}\n\nApp: ${key}\nAconteceu: ${plural(count, "vez", "vezes")}\nPrimeira vez: ${dateTime(firstSeenAt)}\nÚltima vez: ${dateTime(lastSeenAt)}`];
  if (stack) parts.push(`Pilha de chamadas\n\n${stack}`);
  if (before) parts.push(`Log antes do erro\n\n${before}`);
  return `${parts.join("\n\n\n")}\n`;
}

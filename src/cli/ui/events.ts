import { stripVTControlCharacters, styleText } from "node:util";
import type { AppEvent } from "../../shared/protocol.ts";
import { eventText } from "./status.ts";

const TYPE_WIDTH = 9;

/** Uma linha do histórico: quando, o quê e por quê. */
export function formatEvent(event: AppEvent, showApp: boolean): string {
  const when = new Date(event.at).toLocaleString("sv");
  const type = eventText(event.type);
  const space = " ".repeat(Math.max(0, TYPE_WIDTH - stripVTControlCharacters(type).length));
  const app = showApp ? `${styleText("bold", event.app)}  ` : "";
  return `${styleText("gray", when)}  ${type}${space}  ${app}${event.detail ?? ""}`;
}

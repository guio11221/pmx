import type { ReactNode } from "react";
import { Icon } from "@/components/Icon.tsx";
import { badgeOf, iconOf, kindOf } from "@/lib/fileKinds.ts";

/** O desenho de um arquivo ou de uma pasta. As linguagens mais comuns têm a sigla delas, como nos editores. */
export function FileIcon({ name, folder = false }: { name: string; folder?: boolean }): ReactNode {
  const badge = folder ? undefined : badgeOf(name);
  if (badge) return <span className="file-icon file-badge" data-badge={badge} aria-hidden="true">{badge}</span>;
  return <span className="file-icon" data-kind={folder ? "folder" : kindOf(name)}><Icon name={folder ? "folder" : iconOf(name)} /></span>;
}

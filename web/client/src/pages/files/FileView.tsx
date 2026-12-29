import type { ReactNode } from "react";
import type { MachineInfo } from "@web/api.ts";
import { documentOf, imageTypeOf } from "@/lib/fileKinds.ts";
import { splitPath } from "@/lib/files.ts";
import { DocumentView } from "./documents/DocumentView.tsx";
import type { Jump } from "./editor/CodeEditor.tsx";
import { FileEditor } from "./FileEditor.tsx";
import { FileImage } from "./FileImage.tsx";

interface Props {
  machine: MachineInfo;
  path: string;
  tabs: ReactNode;
  jump?: Jump;
  onSaved: () => void;
  onDraft: () => void;
  onDownload: () => void;
}

/** Um arquivo aberto, do jeito que o tipo dele pede. */
export function FileView({ machine, path, tabs, jump, onSaved, onDraft, onDownload }: Props): ReactNode {
  const { name } = splitPath(path);
  const image = imageTypeOf(name);
  const document = documentOf(name);
  if (image) return <FileImage machine={machine} path={path} type={image} tabs={tabs} onDownload={onDownload} />;
  if (document) return <DocumentView machine={machine} path={path} kind={document} tabs={tabs} onDownload={onDownload} />;
  return <FileEditor machine={machine} path={path} tabs={tabs} jump={jump} onSaved={onSaved} onDraft={onDraft} onDownload={onDownload} />;
}

import type { ReactNode } from "react";
import { documentOf, imageTypeOf } from "@/lib/fileKinds.ts";
import { splitPath } from "@/lib/files.ts";
import { DocumentView } from "./documents/DocumentView.tsx";
import { FileEditor, type EditorProps } from "./FileEditor.tsx";
import { FileImage } from "./FileImage.tsx";

/** Um arquivo aberto, do jeito que o tipo dele pede. */
export function FileView(props: EditorProps): ReactNode {
  const { machine, path, tabs, status, onDownload } = props;
  const { name } = splitPath(path);
  const image = imageTypeOf(name);
  const document = documentOf(name);
  if (image) return <FileImage machine={machine} path={path} type={image} tabs={tabs} status={status} onDownload={onDownload} />;
  if (document) return <DocumentView machine={machine} path={path} kind={document} tabs={tabs} onDownload={onDownload} />;
  return <FileEditor {...props} />;
}

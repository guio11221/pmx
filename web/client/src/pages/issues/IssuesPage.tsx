import type { ReactNode } from "react";
import { PageHead } from "@/components/PageHead.tsx";
import { IssueList } from "./IssueList.tsx";

export function IssuesPage(): ReactNode {
  return (
    <>
      <PageHead icon="issues" title="Problemas" note="Erros dos logs e quedas dos apps, com os iguais agrupados" />
      <IssueList />
    </>
  );
}

import type { IssueStatus } from "@web/api.ts";
import { api } from "@/lib/api.ts";

export const VIEWS: Record<IssueStatus, { label: string; empty: string }> = {
  open: { label: "Em aberto", empty: "Nenhum problema em aberto. Erros que aparecerem nos logs e quedas dos apps ficam aqui." },
  resolved: { label: "Resolvidos", empty: "Nenhum problema resolvido." },
  ignored: { label: "Ignorados", empty: "Nenhum problema ignorado." },
};
export const KINDS = { error: "Erro", crash: "Queda" };

/** O que dá para fazer com um problema em cada situação. */
export const ACTIONS: Record<IssueStatus, Array<{ status: IssueStatus; label: string }>> = {
  open: [{ status: "resolved", label: "Resolver" }, { status: "ignored", label: "Ignorar" }],
  resolved: [{ status: "open", label: "Reabrir" }],
  ignored: [{ status: "open", label: "Voltar a acompanhar" }],
};

export const setStatus = (ids: string[], status: IssueStatus): Promise<unknown> => api("POST", "/api/issues/status", { ids, status });

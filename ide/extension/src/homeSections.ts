import { button, escape, type Section } from "./page.ts";
import type { Recent } from "./recent.ts";

export type Look = "dark" | "light" | "system" | "other";

export interface HomeScene {
  version: string;
  /** Os painéis que já abriram algo aqui. */
  panels: string[];
  recent: Recent[];
  look: Look;
}

const LOGO = `<svg class="logo" viewBox="0 0 24 24" aria-hidden="true"><path d="M2 4h6l3.5 8L8 20H2l3.5-8z"/><path class="brand" d="M22 4h-6l-3.5 8 3.5 8h6l-3.5-8z"/></svg>`;
const LOOKS: Array<[Look, string]> = [["system", "Igual ao sistema"], ["light", "Claro"], ["dark", "Escuro"]];

/** A página inicial: voltar a um projeto ou chegar ao painel para abrir outro. */
export function homeSections({ version, panels, recent, look }: HomeScene): Section[] {
  const openPanel = panels.map((panel, i) => button("panel", panels.length > 1 ? `Abrir o painel ${new URL(panel).host}` : "Abrir o painel", panel, i ? "" : ' class="primary"'));
  const list = recent.length ? `<ul class="list">${recent.map(row).join("")}</ul>` : `<p class="muted">Nenhum ainda. No painel web do PMX, abra um projeto e clique em Abrir na IDE. Ele passa a aparecer aqui.</p>`;
  const looks = LOOKS.map(([value, label]) => button("look", label, value, ` aria-pressed="${value === look}"`));
  return [
    { id: "home-head", html: `${LOGO}<div><h1>PMX IDE</h1><p class="muted">Versão ${escape(version)}</p></div>` },
    { id: "home-open", html: `<div class="buttons">${openPanel.join("")}${button("folder", "Abrir uma pasta deste computador")}</div>` },
    { id: "home-recent", html: `<h2>Projetos recentes</h2>${list}` },
    { id: "home-look", html: `<h2>Aparência</h2><div class="buttons">${looks.join("")}${button("themes", "Outros temas…")}</div>` },
    { id: "home-help", html: `<h2>Ajuda</h2><div class="buttons">${button("guide", "Ler o guia da IDE")}${button("commands", "Ver todos os comandos")}</div>` },
  ];
}

function row({ uri, name, folder, server, panel }: Recent): string {
  const place = [server ?? "Neste computador", folder, panel && "o acesso terminou, então abre pelo painel"].filter(Boolean).join(" · ");
  return `<li><div>${button("open", name, uri, ' class="link"')}<p class="muted">${escape(place)}</p></div>${button("forget", "Tirar da lista", uri, ` aria-label="${escape(`Tirar da lista: ${name}`)}"`)}</li>`;
}

/**
 * Se a única aba é o "Bem-vindo" da base. Em um perfil novo, ela pode abri-lo antes de ler da extensão que não deve.
 * O VS Code não diz que aba é essa: ela só vem sem conteúdo conhecido, e ainda não fixada.
 */
export function isWelcome(tabs: ReadonlyArray<{ input: unknown; isPreview: boolean }>): boolean {
  return tabs.length === 1 && tabs[0]!.input === undefined && tabs[0]!.isPreview;
}

/** Uma parte de uma página. Só as que mudaram são trocadas na tela, para não perder o foco nem a seleção. */
export interface Section {
  id: string;
  html: string;
}

/** Um clique em algo com data-act. */
export interface Click {
  act: string;
  value: string;
}

/** O que vem do servidor, como o nome de um erro, pode ter qualquer coisa. */
export const escape = (text: unknown): string => String(text).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export const button = (act: string, label: string, value = "", more = ""): string => `<button type="button" data-act="${act}" data-value="${escape(value)}"${more}>${escape(label)}</button>`;

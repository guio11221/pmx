export function download(name: string, content: string): void {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([content], { type: "text/plain" }));
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

/** Para nomes de arquivo, que não aceitam dois pontos. */
export const fileTime = (): string => new Date().toISOString().slice(0, 19).replaceAll(":", "-");

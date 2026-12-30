import { Menu } from "electron";

/** O menu aparece com Alt. Ele substitui o do Electron, em que Ctrl W fecharia a janela e Ctrl R recarregaria sem querer. */
export function buildMenu({ reload, quit }: { reload: () => void; quit: () => void }): Menu {
  return Menu.buildFromTemplate([
    {
      label: "Janela",
      submenu: [
        { label: "Recarregar", accelerator: "F5", click: reload },
        { role: "close", label: "Fechar", accelerator: "Alt+F4" },
        { type: "separator" },
        { label: "Sair", click: quit },
      ],
    },
    {
      label: "Ver",
      submenu: [
        { role: "zoomIn", label: "Aumentar", accelerator: "Ctrl+Plus" },
        // O mesmo "+", sem precisar do Shift.
        { role: "zoomIn", label: "Aumentar", accelerator: "Ctrl+=", visible: false },
        { role: "zoomOut", label: "Diminuir", accelerator: "Ctrl+-" },
        { role: "resetZoom", label: "Tamanho normal", accelerator: "Ctrl+0" },
        { type: "separator" },
        { role: "togglefullscreen", label: "Tela cheia", accelerator: "F11" },
        { role: "toggleDevTools", label: "Ferramentas de desenvolvedor", accelerator: "Ctrl+Shift+I" },
      ],
    },
  ]);
}

import { Menu } from "electron";

interface Actions {
  switchPanel: () => void;
  reload: () => void;
  quit: () => void;
}

/** O menu aparece com Alt. Ele substitui o do Electron, em que Ctrl W fecharia a janela e Ctrl R recarregaria no meio do terminal. */
export function buildMenu({ switchPanel, reload, quit }: Actions): Menu {
  return Menu.buildFromTemplate([
    {
      label: "Painel",
      submenu: [
        { label: "Trocar de painel…", click: switchPanel },
        { label: "Recarregar", accelerator: "F5", click: reload },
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

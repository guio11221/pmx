import { useState, type ReactNode } from "react";
import { TERMINAL_LOCKED } from "@web/api.ts";
import { api } from "@/lib/api.ts";
import { splitPath } from "@/lib/files.ts";
import { usePanel } from "@/live/PanelContext.ts";
import { Dialog } from "./Dialog.tsx";
import { UnlockDialog } from "./UnlockDialog.tsx";

const GUIDE = "https://github.com/guio11221/pmx/blob/master/docs/guia/ide.md";

interface Place {
  machineId: string;
  folder: string;
}

/** Abre um projeto na IDE instalada neste computador. `view` precisa estar na tela. */
export function useOpenIde(): { openIde: (place: Place) => void; view: ReactNode } {
  const { fail } = usePanel();
  const [locked, setLocked] = useState<Place>();
  const [opening, setOpening] = useState<Place>();

  const openIde = (place: Place) => {
    api<{ link: string }>("POST", "/api/ide/link", place).then(({ link }) => {
      setOpening(place);
      // O navegador entrega o link à IDE, e a página continua aberta.
      location.assign(link);
    }, (e: Error) => (e.message === TERMINAL_LOCKED ? setLocked(place) : fail(e.message)));
  };
  const view = (
    <>
      {locked && <UnlockDialog onDone={(unlocked) => { setLocked(undefined); if (unlocked) openIde(locked); }} />}
      {opening && (
        <Dialog title="Abrindo na IDE" onClose={() => setOpening(undefined)}>
          {/* O navegador não conta se havia um programa para o link, então o caminho para quem não tem fica à vista. */}
          <p className="question">Se o navegador perguntar, deixe-o abrir a PMX IDE. {splitPath(opening.folder).name || opening.folder} aparece nela em seguida.</p>
          <p className="question">Nada abriu? A IDE pode não estar instalada neste computador. <a href={GUIDE} target="_blank" rel="noreferrer">Como instalar</a></p>
          <div className="buttons dialog-buttons">
            <button type="button" onClick={() => openIde(opening)}>Tentar de novo</button>
            <button type="button" className="primary" onClick={() => setOpening(undefined)}>Pronto</button>
          </div>
        </Dialog>
      )}
    </>
  );
  return { openIde, view };
}

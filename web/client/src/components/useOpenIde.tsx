import { useState, type ReactNode } from "react";
import { TERMINAL_LOCKED } from "@web/api.ts";
import { ideDownload, IDE_RELEASES, type IdePlace } from "@web/ide.ts";
import { api } from "@/lib/api.ts";
import { splitPath } from "@/lib/files.ts";
import { usePanel } from "@/live/PanelContext.ts";
import { Dialog } from "./Dialog.tsx";
import { UnlockDialog } from "./UnlockDialog.tsx";

const GUIDE = "https://github.com/guio11221/pmx/blob/master/docs/guia/ide.md";
/** O instalador para este computador, ou a ajuda, se não houver um. */
const INSTALLER = ideDownload(/Windows/.test(navigator.userAgent) ? "win32-x64" : /Linux x86_64/.test(navigator.userAgent) ? "linux-x64" : "");

interface Target {
  machineId: string;
  folder: string;
  /** Abre já neste ponto do código. */
  place?: IdePlace;
}

/** Abre um projeto na IDE instalada neste computador. `view` precisa estar na tela. */
export function useOpenIde(): { openIde: (target: Target) => void; view: ReactNode } {
  const { fail } = usePanel();
  const [locked, setLocked] = useState<Target>();
  const [opening, setOpening] = useState<Target>();

  const openIde = (target: Target) => {
    api<{ link: string }>("POST", "/api/ide/link", target).then(({ link }) => {
      setOpening(target);
      // O navegador entrega o link à IDE, e a página continua aberta.
      location.assign(link);
    }, (e: Error) => (e.message === TERMINAL_LOCKED ? setLocked(target) : fail(e.message)));
  };
  const view = (
    <>
      {locked && <UnlockDialog onDone={(unlocked) => { setLocked(undefined); if (unlocked) openIde(locked); }} />}
      {opening && (
        <Dialog title="Abrindo na IDE" onClose={() => setOpening(undefined)}>
          {/* O navegador não conta se havia um programa para o link, então o caminho para quem não tem fica à vista. */}
          <p className="question">Se o navegador perguntar, deixe-o abrir a PMX IDE. {splitPath(opening.folder).name || opening.folder} aparece nela em seguida.</p>
          <p className="question">Nada abriu? A IDE pode não estar instalada neste computador. {INSTALLER ? "Baixe, instale e clique em Tentar de novo. " : ""}<a href={GUIDE} target="_blank" rel="noreferrer">Como instalar</a></p>
          <div className="buttons dialog-buttons">
            {INSTALLER && <a className="button secondary" href={`${IDE_RELEASES}/latest/download/${INSTALLER}`} rel="noreferrer">Baixar a IDE</a>}
            <button type="button" onClick={() => openIde(opening)}>Tentar de novo</button>
            <button type="button" className="primary" onClick={() => setOpening(undefined)}>Pronto</button>
          </div>
        </Dialog>
      )}
    </>
  );
  return { openIde, view };
}

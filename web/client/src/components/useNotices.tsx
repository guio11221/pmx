import { useCallback, useEffect, useState, type ReactNode } from "react";
import type { PanelState, Question } from "@/live/PanelContext.ts";
import { Dialog } from "./Dialog.tsx";
import { Icon } from "./Icon.tsx";

const FAILURE_MS = 8000;
const NOTICE_MS = 3500;

/** Os avisos que passam e a pergunta antes de algo sem volta. `view` precisa estar na tela. */
export function useNotices(): Pick<PanelState, "confirm" | "notify" | "fail"> & { view: ReactNode } {
  const [failure, setFailure] = useState("");
  const [notice, setNotice] = useState("");
  const [question, setQuestion] = useState<Question & { answer: (yes: boolean) => void }>();
  useEffect(() => {
    if (!failure) return;
    const timer = setTimeout(setFailure, FAILURE_MS, "");
    return () => clearTimeout(timer);
  }, [failure]);
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(setNotice, NOTICE_MS, "");
    return () => clearTimeout(timer);
  }, [notice]);
  const confirm = useCallback((asked: Question) => new Promise<boolean>((resolve) => setQuestion({ ...asked, answer: (yes) => { setQuestion(undefined); resolve(yes); } })), []);

  const view = (
    <>
      {notice && !failure && <div className="toast good" role="status"><Icon name="check" /><p>{notice}</p></div>}
      {question && (
        <Dialog title={question.title} onClose={() => question.answer(false)}>
          <p className="question">{question.text}</p>
          <div className="buttons dialog-buttons">
            <button type="button" onClick={() => question.answer(false)}>Cancelar</button>
            <button type="button" className="danger solid" onClick={() => question.answer(true)}>{question.button}</button>
          </div>
        </Dialog>
      )}
      {failure && (
        <div className="toast" role="alert">
          <p>{failure}</p>
          <button type="button" className="icon-button" aria-label="Fechar aviso" onClick={() => setFailure("")}><Icon name="close" /></button>
        </div>
      )}
    </>
  );
  return { confirm, notify: setNotice, fail: setFailure, view };
}

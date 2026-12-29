import { passwordProblem } from "@web/password.ts";
import { useId, useState, type ChangeEvent, type FormEvent, type KeyboardEvent, type ReactNode } from "react";
import { Icon } from "./Icon.tsx";

interface FormProps {
  submit: string;
  danger?: boolean;
  children: ReactNode;
  /** Recebe os campos pelo nome. Se falhar, a mensagem do erro aparece no formulário. */
  onSubmit: (fields: Record<string, string>) => Promise<void>;
}

export function Form({ submit, danger, children, onSubmit }: FormProps): ReactNode {
  const [problem, setProblem] = useState("");
  const [sending, setSending] = useState(false);
  const send = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    setSending(true);
    setProblem("");
    try {
      await onSubmit(Object.fromEntries([...new FormData(form)].map(([name, value]) => [name, String(value)])));
    } catch (e) {
      setProblem((e as Error).message);
    }
    setSending(false);
  };
  return (
    <form className="form" onSubmit={send}>
      {children}
      {problem && <p className="problem" role="alert">{problem}</p>}
      <button type="submit" className={danger ? "danger" : "primary"} disabled={sending}>{submit}</button>
    </form>
  );
}

interface FieldProps {
  label: string;
  name: string;
  type?: string;
  autoComplete?: string;
  minLength?: number;
  maxLength?: number;
  hint?: string;
  autoFocus?: boolean;
  defaultValue?: string;
}

export function Field({ label, hint, ...input }: FieldProps): ReactNode {
  if (input.type === "password") return <PasswordField label={label} hint={hint} {...input} />;
  return (
    <label className="field">
      <span>{label}</span>
      <input required {...input} />
      {hint && <small>{hint}</small>}
    </label>
  );
}

/** Uma senha que dá para conferir antes de enviar. Avisa do Caps Lock, que costuma ser o motivo de ela falhar. */
export function PasswordField({ label, hint, known, ...input }: FieldProps & {
  /** Para uma senha nova: o que se sabe da pessoa e não deve estar nela. Os campos `name` e `email` do formulário também contam. */
  known?: string[];
}): ReactNode {
  const id = useId();
  const [shown, setShown] = useState(false);
  const [capsLock, setCapsLock] = useState(false);
  const [problem, setProblem] = useState<string>();
  const [typed, setTyped] = useState(false);
  const watchCaps = (event: KeyboardEvent) => setCapsLock(event.getModifierState("CapsLock"));
  const check = ({ target }: ChangeEvent<HTMLInputElement>) => {
    const fields = new FormData(target.form!);
    setTyped(target.value !== "");
    setProblem(passwordProblem(target.value, [...known!, String(fields.get("name") ?? ""), String(fields.get("email") ?? "")]));
  };
  const note = capsLock ? "O Caps Lock está ligado." : known && typed ? problem ?? "Boa senha." : hint;
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <span className="password">
        <input id={id} required {...input} type={shown ? "text" : "password"} spellCheck={false} autoCapitalize="none" aria-describedby={note ? `${id}-note` : undefined}
          onKeyDown={watchCaps} onKeyUp={watchCaps} onBlur={() => setCapsLock(false)} onChange={known && check} />
        <button type="button" className="icon-button" aria-label="Mostrar a senha" aria-pressed={shown} title={shown ? "Esconder a senha" : "Mostrar a senha"} onClick={() => setShown(!shown)}><Icon name={shown ? "eye-off" : "eye"} /></button>
      </span>
      {note && <small id={`${id}-note`} data-kind={capsLock ? "wait" : known && typed ? (problem ? "wait" : "good") : undefined}>{note}</small>}
    </div>
  );
}

/** O código do celular. Com os 6 dígitos, o formulário segue sozinho. */
export function CodeField({ recovery, waits }: { recovery?: boolean; /** Há outro campo antes dele. */ waits?: boolean }): ReactNode {
  return recovery ? <Field key="recovery" label="Código de recuperação" name="code" autoComplete="off" maxLength={20} autoFocus />
    : (
      <label key="app" className="field code-field">
        <span>Código do aplicativo</span>
        <input required name="code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" title="Os 6 números do aplicativo" maxLength={6} autoFocus={!waits}
          onChange={({ target }) => /^\d{6}$/.test(target.value) && target.form!.requestSubmit()} />
      </label>
    );
}

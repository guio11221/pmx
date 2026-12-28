import { useState, type FormEvent, type ReactNode } from "react";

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
}

export function Field({ label, hint, ...input }: FieldProps): ReactNode {
  return (
    <label className="field">
      <span>{label}</span>
      <input required {...input} />
      {hint && <small>{hint}</small>}
    </label>
  );
}

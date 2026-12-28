import { useCallback, useEffect, useState, type ReactNode } from "react";
import type { SessionInfo } from "@web/api.ts";
import { Logo } from "@/components/Logo.tsx";
import { api } from "@/lib/api.ts";
import { SignIn } from "@/pages/account/SignIn.tsx";
import { ControlPanel } from "./ControlPanel.tsx";

/** Decide entre o login e o painel. */
export function App(): ReactNode {
  const [session, setSession] = useState<SessionInfo>();
  const [problem, setProblem] = useState("");
  const load = useCallback(() => {
    setProblem("");
    api<SessionInfo>("GET", "/api/session").then(setSession, (e: Error) => setProblem(e.message));
  }, []);
  useEffect(load, [load]);

  if (problem) return <main className="sign-in"><Logo /><p className="problem">{problem}</p><button type="button" onClick={load}>Tentar de novo</button></main>;
  if (!session) return null;
  if (!session.user) return <SignIn setup={session.setup} onDone={setSession} />;
  return <ControlPanel user={session.user} onSignedOut={() => setSession({ setup: false })} />;
}

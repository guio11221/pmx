import { useCallback, useEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import type { SessionInfo } from "@web/api.ts";
import { Logo } from "@/components/Logo.tsx";
import { api, enter } from "@/lib/api.ts";
import { InvitePage } from "@/pages/account/InvitePage.tsx";
import { SignIn } from "@/pages/account/SignIn.tsx";
import { ControlPanel } from "./ControlPanel.tsx";

const watchHash = (notify: () => void) => {
  addEventListener("hashchange", notify);
  return () => removeEventListener("hashchange", notify);
};
/** O convite não pode ficar no histórico do navegador depois de usado. */
const leaveInvite = () => { history.replaceState(null, "", "#/servers"); dispatchEvent(new HashChangeEvent("hashchange")); };

/** Decide entre o login e o painel. */
export function App(): ReactNode {
  const [session, setSession] = useState<SessionInfo>();
  const [problem, setProblem] = useState("");
  const load = useCallback(() => {
    setProblem("");
    enter().then(setSession, (e: Error) => setProblem(e.message));
  }, []);
  useEffect(load, [load]);
  const invite = useSyncExternalStore(watchHash, () => /^#\/invite\/([\w-]+)$/.exec(location.hash)?.[1]);

  if (problem) return <main className="sign-in"><Logo /><p className="problem">{problem}</p><button type="button" onClick={load}>Tentar de novo</button></main>;
  if (!session) return null;
  if (invite) {
    return <InvitePage token={invite} user={session.user?.name} onDone={(entered) => { leaveInvite(); setSession(entered); }} onLeave={leaveInvite}
      onSignOut={() => void api("POST", "/api/logout").then(() => setSession({ setup: false }), (e: Error) => setProblem(e.message))} />;
  }
  if (!session.user) return <SignIn setup={session.setup} onDone={setSession} />;
  return <ControlPanel user={session.user} onSignedOut={() => setSession({ setup: false })} />;
}

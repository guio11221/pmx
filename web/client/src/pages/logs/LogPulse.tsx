import { useEffect, useRef, useState, type ReactNode } from "react";
import { pulse, type Beat, type LogRecord } from "./records.ts";

const SECONDS = 60;
/** O ritmo é a média destes, sem o segundo que ainda não acabou. */
const RATE_SECONDS = 10;

/** O último minuto do log: uma coluna por segundo, com os erros em vermelho. Continua andando com o log pausado. */
export function LogPulse({ records }: { records: LogRecord[] }): ReactNode {
  const latest = useRef(records);
  latest.current = records;
  const [beats, setBeats] = useState<Beat[]>([]);
  useEffect(() => {
    const look = () => setBeats(pulse(latest.current, SECONDS));
    look();
    const timer = setInterval(look, 1000);
    return () => clearInterval(timer);
  }, []);
  const max = Math.max(1, ...beats.map((b) => b.total));
  const rate = beats.slice(-RATE_SECONDS - 1, -1).reduce((sum, b) => sum + b.total, 0) / RATE_SECONDS;
  const errors = beats.reduce((sum, b) => sum + b.error, 0);
  const text = rate ? `${rate.toLocaleString("pt-BR", { maximumFractionDigits: rate < 10 ? 1 : 0 })} por segundo` : "sem linhas novas";
  return (
    <span className="log-pulse" title={`No último minuto. ${errors ? `Erros: ${errors}` : "Nenhum erro"}`}>
      <span className="log-beats" aria-hidden="true">
        {beats.map((b, i) => <i key={i} style={{ height: `${(b.total / max) * 100}%` }}>{b.error > 0 && <b style={{ height: `${(b.error / b.total) * 100}%` }} />}</i>)}
      </span>
      {text}
    </span>
  );
}

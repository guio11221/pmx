import type { ReactNode } from "react";
import { LEVELS, type Level } from "@web/access.ts";
import { Icon } from "@/components/Icon.tsx";
import { highest, LEVEL_LABELS, LEVEL_NOTES, levelsAbove, placeId, projectsOf, type Choices } from "@/lib/access.ts";
import { usePanel } from "@/live/PanelContext.ts";

/** Onde a pessoa entra, e até onde vai em cada lugar. */
export function GrantFields({ choices, onChange }: { choices: Choices; onChange: (choices: Choices) => void }): ReactNode {
  const { machines } = usePanel();
  const everywhere = choices[placeId()];
  const choose = (place: string, level: Level | undefined) => {
    const { [place]: _, ...others } = choices;
    onChange(level ? { ...others, [place]: level } : others);
  };
  return (
    <div className="grants">
      <ul className="grant-list">
        <Place name="Todos os servidores" note="Inclusive os que você conectar depois" level={everywhere} onChoose={(level) => choose(placeId(), level)} />
        {machines.map((machine) => {
          const own = choices[placeId(machine.id)];
          const given = highest(everywhere, own);
          return [
            <Place key={machine.id} server name={machine.name} level={own} given={everywhere} onChoose={(level) => choose(placeId(machine.id), level)} />,
            ...projectsOf(machine, choices).map((project) => {
              const place = placeId(machine.id, project);
              return <Place key={place} project name={project} level={choices[place]} given={given} onChoose={(level) => choose(place, level)} />;
            }),
          ];
        })}
      </ul>
      <dl className="grant-levels">{LEVELS.map((level) => <div key={level}><dt>{LEVEL_LABELS[level]}</dt><dd>{LEVEL_NOTES[level]}</dd></div>)}</dl>
      {Object.values(choices).includes("full") && <p className="undo-warning"><Icon name="issues" /><span><b>Servidor inteiro</b> abre um terminal na máquina, com o usuário do PMX: a pessoa pode ler senhas e apagar qualquer coisa nela. Dê só a quem você confiaria a senha do servidor.</span></p>}
    </div>
  );
}

function Place({ name, note, level, given, server, project, onChoose }: { name: string; note?: string; level?: Level; /** O que já vem de cima. */ given?: Level; server?: boolean; project?: boolean; onChoose: (level: Level | undefined) => void }): ReactNode {
  const options = levelsAbove(given, project === true);
  // Uma escolha que ficou menor do que a de cima não muda nada, mas continua à vista.
  if (level && !options.includes(level)) options.unshift(level);
  return (
    <li data-project={project || undefined}>
      <span>{server && <Icon name="servers" />}{name}{note && <small>{note}</small>}</span>
      <select aria-label={`Acesso a ${name}`} value={level ?? ""} data-on={level !== undefined || undefined} disabled={!options.length} onChange={(e) => onChoose((e.target.value || undefined) as Level | undefined)}>
        <option value="">{given ? `${LEVEL_LABELS[given]}, como acima` : "Sem acesso"}</option>
        {options.map((option) => <option key={option} value={option}>{LEVEL_LABELS[option]}</option>)}
      </select>
    </li>
  );
}

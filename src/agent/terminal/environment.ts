/** O ambiente de quem abriu o PMX, sem o que só valia para ele. */
export function shellEnvironment(): NodeJS.ProcessEnv {
  return { ...process.env, PMX_APP: undefined, NODE_ENV: undefined, NO_COLOR: undefined, TERM: "xterm-256color", COLORTERM: "truecolor" };
}

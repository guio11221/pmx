import type { ReactNode } from "react";

const MARK = "M390 0H357L324 60L357 120H390L357 60Z";

export function Logo(): ReactNode {
  return (
    <svg className="logo" viewBox="0 0 390 120" role="img" aria-label="PMX">
      <g fill="currentColor">
        <path fillRule="evenodd" d="M0 0H56A38 38 0 0 1 56 76H28V120H0ZM28 26V50H54A12 12 0 0 0 54 26Z" />
        <path d="M112 120V0H142L174 52L206 0H236V120H208V50L182 92H166L140 50V120Z" />
        <path d="M252 0H285L318 60L285 120H252L285 60Z" />
      </g>
      <path className="logo-mark" d={MARK} />
    </svg>
  );
}

/** Só o X, para o menu recolhido. */
export function LogoMark(): ReactNode {
  return (
    <svg className="logo logo-short" viewBox="252 0 138 120" aria-hidden="true">
      <path fill="currentColor" d="M252 0H285L318 60L285 120H252L285 60Z" />
      <path className="logo-mark" d={MARK} />
    </svg>
  );
}

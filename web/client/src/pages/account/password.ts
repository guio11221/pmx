import { MIN_PASSWORD } from "@web/password.ts";

export const NEW_PASSWORD = { type: "password", autoComplete: "new-password", minLength: MIN_PASSWORD, maxLength: 200, hint: `Pelo menos ${MIN_PASSWORD} caracteres. Uma frase curta funciona bem.` };

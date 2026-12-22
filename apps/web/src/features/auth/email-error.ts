/** The message under an e-mail field the browser's own rules refuse, or null when they accept it. */
export function emailError({ validity }: HTMLInputElement): string | null {
  if (validity.valueMissing) return 'Informe o seu e-mail.';
  return validity.typeMismatch ? 'Informe um e-mail válido.' : null;
}

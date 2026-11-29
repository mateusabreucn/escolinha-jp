const onlyDigits = (value: string, max: number) => value.replace(/\D/g, '').slice(0, max);

/** `000.000.000-00` as the user types. The schema reads the digits back out. */
export function maskCpf(value: string): string {
  const digits = onlyDigits(value, 11);
  const parts = [digits.slice(0, 3), digits.slice(3, 6), digits.slice(6, 9)];
  const head = parts.filter((part) => part !== '').join('.');
  return digits.length > 9 ? `${head}-${digits.slice(9)}` : head;
}

/** `(00) 0000-0000` or `(00) 00000-0000`, depending on how many digits there are. */
export function maskPhone(value: string): string {
  const digits = onlyDigits(value, 11);
  if (digits.length <= 2) return digits === '' ? '' : `(${digits}`;
  const area = `(${digits.slice(0, 2)}) `;
  const rest = digits.slice(2);
  if (rest.length <= 4) return `${area}${rest}`;
  const split = digits.length === 11 ? 5 : 4;
  return `${area}${rest.slice(0, split)}-${rest.slice(split)}`;
}

/** The two-letter state, upper case (`go` becomes `GO`). */
export function maskState(value: string): string {
  return value
    .replace(/[^A-Za-z]/g, '')
    .toUpperCase()
    .slice(0, 2);
}

/** `00000-000`. */
export function maskCep(value: string): string {
  const digits = onlyDigits(value, 8);
  return digits.length > 5 ? `${digits.slice(0, 5)}-${digits.slice(5)}` : digits;
}

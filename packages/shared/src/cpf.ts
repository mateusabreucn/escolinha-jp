function checkDigit(digits: number[], length: number): number {
  const sum = digits
    .slice(0, length)
    .reduce((total, digit, index) => total + digit * (length + 1 - index), 0);
  const remainder = (sum * 10) % 11;
  return remainder === 10 ? 0 : remainder;
}

/** Validates a Brazilian CPF (punctuation allowed): length, repeated digits and both check digits. */
export function isValidCpf(value: string): boolean {
  const onlyDigits = value.replace(/\D/g, '');
  if (onlyDigits.length !== 11 || /^(\d)\1{10}$/.test(onlyDigits)) return false;

  const digits = [...onlyDigits].map(Number);
  return checkDigit(digits, 9) === digits[9] && checkDigit(digits, 10) === digits[10];
}

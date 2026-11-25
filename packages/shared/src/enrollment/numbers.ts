function assertPositiveInteger(n: number, what: string): void {
  if (!Number.isInteger(n) || n < 1) throw new Error(`${what} must be a positive integer: ${n}`);
}

/** `INS-2026-0043`: year of submission and a sequence number that keeps growing across years. */
export function formatProtocol(year: number, n: number): string {
  if (!Number.isInteger(year) || year < 1000 || year > 9999) {
    throw new Error(`Year must have four digits: ${year}`);
  }
  assertPositiveInteger(n, 'Protocol number');
  return `INS-${year}-${String(n).padStart(4, '0')}`;
}

/** `#001`: the registration number with at least three digits. */
export function formatRegistration(n: number): string {
  assertPositiveInteger(n, 'Registration number');
  return `#${String(n).padStart(3, '0')}`;
}

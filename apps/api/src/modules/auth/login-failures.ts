export interface LoginFailureCounterOptions {
  maxFailures: number;
  windowMs: number;
  now?: () => number;
}

/**
 * Failed logins per (email, IP) pair in a sliding window, in memory: the API runs as one
 * instance (M3-D9). Keyed by the pair, so an attacker elsewhere can't lock the real user out.
 * Unknown emails are counted exactly like known ones.
 */
export class LoginFailureCounter {
  private readonly failures = new Map<string, number[]>();
  private readonly maxFailures: number;
  private readonly windowMs: number;
  private readonly now: () => number;
  private lastSweep: number;

  constructor({ maxFailures, windowMs, now = Date.now }: LoginFailureCounterOptions) {
    this.maxFailures = maxFailures;
    this.windowMs = windowMs;
    this.now = now;
    this.lastSweep = now();
  }

  /** Number of pairs currently tracked. */
  get size(): number {
    return this.failures.size;
  }

  isBlocked(email: string, ip: string): boolean {
    return this.recent(this.key(email, ip)).length >= this.maxFailures;
  }

  recordFailure(email: string, ip: string): void {
    this.sweep();
    const key = this.key(email, ip);
    // Only the latest `maxFailures` matter for the decision, so the list never grows further.
    const recent = [...this.recent(key), this.now()].slice(-this.maxFailures);
    this.failures.set(key, recent);
  }

  clear(email: string, ip: string): void {
    this.failures.delete(this.key(email, ip));
  }

  private key(email: string, ip: string): string {
    return `${email}\u0000${ip}`;
  }

  private recent(key: string): number[] {
    const cutoff = this.now() - this.windowMs;
    return (this.failures.get(key) ?? []).filter((at) => at > cutoff);
  }

  /** Drops pairs with no failure left in the window, at most once per window. */
  private sweep(): void {
    const now = this.now();
    if (now - this.lastSweep < this.windowMs) return;
    this.lastSweep = now;
    const cutoff = now - this.windowMs;
    for (const [key, times] of this.failures) {
      if (times.every((at) => at <= cutoff)) this.failures.delete(key);
    }
  }
}

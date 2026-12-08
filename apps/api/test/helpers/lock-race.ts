import type { LightMyRequestResponse } from 'fastify';
import type postgres from 'postgres';
import { expect, vi } from 'vitest';

/** Waits until exactly one backend of the test database waits for a lock. */
export async function untilOneWaitsForALock(gate: postgres.Sql): Promise<void> {
  await vi.waitFor(
    async () => {
      const [row] = await gate<{ n: number }[]>`
        select count(*)::int as n from pg_stat_activity
        where datname = current_database() and wait_event_type = 'Lock'
      `;
      expect(row?.n).toBe(1);
    },
    { timeout: 5000, interval: 20 },
  );
}

/**
 * Runs `request` while another transaction has run `change` and not committed yet, then commits
 * it. The request must wait for the row and see the change.
 */
export async function racingCommit(
  gate: postgres.Sql,
  change: (sql: postgres.ReservedSql) => Promise<unknown>,
  request: () => Promise<LightMyRequestResponse>,
): Promise<LightMyRequestResponse> {
  const other = await gate.reserve();
  try {
    await other`begin`;
    await change(other);
    const pending = request();
    await untilOneWaitsForALock(gate);
    await other`commit`;
    return await pending;
  } finally {
    await other`rollback`;
    other.release();
  }
}

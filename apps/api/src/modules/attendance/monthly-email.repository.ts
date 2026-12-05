import { scheduledRuns } from '../../db/schema/index.js';
import type { DbExecutor } from '../auth/auth.repository.js';

/**
 * Records a run of a job for a period (M6-D22). False when it was already recorded. Pass the
 * transaction that does the job's work: while it is open, another one inserting the same key waits,
 * then gets false if it committed and takes the run over if it rolled back.
 */
export async function insertScheduledRun(
  db: DbExecutor,
  run: { job: string; period: string; ranAt: Date },
): Promise<boolean> {
  const inserted = await db
    .insert(scheduledRuns)
    .values(run)
    .onConflictDoNothing()
    .returning({ job: scheduledRuns.job });
  return inserted.length > 0;
}

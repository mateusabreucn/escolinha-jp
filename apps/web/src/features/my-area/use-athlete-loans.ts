import { getApiAthletesByIdLoansOptions } from '@escolinha/api-client';
import { useQuery } from '@tanstack/react-query';

/**
 * The athlete's own uniform loans (`GET /api/athletes/:id/loans`, M8-D20).
 * Never queries any other inventory or loans endpoint.
 */
export function useAthleteLoans(athleteId: string, enabled = true) {
  return useQuery({
    ...getApiAthletesByIdLoansOptions({ path: { id: athleteId } }),
    enabled: enabled && athleteId.length > 0,
    retry: false,
  });
}

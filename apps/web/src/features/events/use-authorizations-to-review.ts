import { getApiTravelAuthorizationsOptions } from '@escolinha/api-client';
import { can, type Actor } from '@escolinha/shared';
import { useQuery } from '@tanstack/react-query';

/**
 * How many travel authorizations wait for review, for the badge on "Eventos" (M7-D12). Zero, with
 * no request, for whoever does not review.
 */
export function useAuthorizationsToReview(actor: Actor | null): number {
  const queue = useQuery({
    ...getApiTravelAuthorizationsOptions({ query: { status: 'pending' } }),
    enabled: can(actor, 'travelAuthorizations.reviewQueue'),
    retry: false,
    // The panel is left open on a phone: coming back to it asks again.
    refetchOnWindowFocus: true,
  });
  return queue.data?.authorizations.length ?? 0;
}

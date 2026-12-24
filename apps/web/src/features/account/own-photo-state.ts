import {
  client,
  getApiAuthMeQueryKey,
  type CurrentUser,
  type CurrentUserWithContexts,
} from '@escolinha/api-client';
import type { QueryClient } from '@tanstack/react-query';
import { usePhotoVersion } from '@/components/photo/photo-version';

/** The signed-in user as `/auth/me` tells it, with what says whether they have a photo. */
export type PhotoUser = CurrentUser & Pick<CurrentUserWithContexts, 'hasPhoto'>;

/**
 * The address of the signed-in person's own photo, or `null` when they have none. An answer from
 * before the field existed (and the user remembered for the offline roll call) counts as none.
 */
export function useOwnPhotoUrl(user: Pick<PhotoUser, 'id' | 'hasPhoto'> | null): string | null {
  const version = usePhotoVersion(user?.id);
  if (!user?.hasPhoto) return null;
  return client.buildUrl({ url: '/api/me/photo', query: { v: version } });
}

/**
 * After the photo of the signed-in person changed: the account and the header show it at once, and
 * `/auth/me` is asked again. `isTheirs` is false when someone else signed in meanwhile.
 */
export function setOwnPhoto(
  queryClient: QueryClient,
  isTheirs: (user: PhotoUser) => boolean,
  hasPhoto: boolean,
) {
  const queryKey = getApiAuthMeQueryKey();
  const user = queryClient.getQueryData<PhotoUser>(queryKey);
  if (!user || !isTheirs(user)) return;
  queryClient.setQueryData<PhotoUser>(queryKey, { ...user, hasPhoto });
  void queryClient.invalidateQueries({ queryKey });
}

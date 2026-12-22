import { getApiAuthMeQueryKey } from '@escolinha/api-client';
import type { QueryClient } from '@tanstack/react-query';

/**
 * A request answered 403 `password_expired`: the cached `/auth/me` says so from now on, and the
 * route guard opens the change screen. With no cached answer yet, it is asked again.
 */
export async function flagPasswordExpired(queryClient: QueryClient): Promise<void> {
  const queryKey = getApiAuthMeQueryKey();
  if (!queryClient.getQueryData(queryKey)) {
    void queryClient.invalidateQueries({ queryKey });
    return;
  }
  // An answer still on its way could put the earlier state back.
  await queryClient.cancelQueries({ queryKey });
  queryClient.setQueryData(queryKey, (user) => user && { ...user, passwordExpired: true });
}

/**
 * The password was changed: the cached user is current again, data no screen is showing is dropped
 * (it may hold refusals from while the password was expired) and the rest is read again.
 */
export async function applyPasswordChange(
  queryClient: QueryClient,
  passwordExpiresAt: string,
): Promise<void> {
  const queryKey = getApiAuthMeQueryKey();
  await queryClient.cancelQueries({ queryKey });
  queryClient.removeQueries({ type: 'inactive' });
  queryClient.setQueryData(
    queryKey,
    (user) => user && { ...user, passwordExpired: false, passwordExpiresAt },
  );
  void queryClient.invalidateQueries();
}

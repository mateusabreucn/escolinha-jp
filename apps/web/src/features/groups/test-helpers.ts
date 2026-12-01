import type { CurrentUser, Group, GroupMember } from '@escolinha/api-client';
import { afterEach, beforeEach, vi } from 'vitest';
import { mockSession } from '@/test/api-mocks';
import { renderRoutes } from '@/test/render-routes';
import { mockCatalogs, mockCoaches, mockGroup, mockMembers, mockPicker } from './test-fixtures';
import type { AthletePickerItem } from '@escolinha/api-client';

/** Today in the group tests. The fake clock is set to midday of this day in Rio Verde. */
export const TODAY = '2026-12-01';

/**
 * Freezes `Date` at `TODAY` for the tests of the file (timers stay real, so `findBy…` and user
 * events keep working). The leave and add dialogs default to today, so this keeps them off the
 * real calendar.
 */
export function useFixedToday() {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(`${TODAY}T15:00:00.000Z`));
  });
  afterEach(() => {
    vi.useRealTimers();
  });
}

export interface OpenGroupOptions {
  today?: GroupMember[];
  history?: GroupMember[];
  picker?: AthletePickerItem[];
  path?: string;
}

/** Mocks everything the group page reads, then renders `/grupos/:id` (or `path`). */
export function openGroup(user: CurrentUser, group: Group, options: OpenGroupOptions = {}) {
  mockSession(user);
  mockGroup(group);
  mockCatalogs();
  mockCoaches();
  const calls = {
    members: mockMembers(group.id, options.today ?? [], options.history),
    picker: mockPicker(options.picker ?? []),
  };
  const rendered = renderRoutes(options.path ?? `/grupos/${group.id}`);
  return { ...rendered, calls };
}

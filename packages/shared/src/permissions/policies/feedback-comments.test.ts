import { describe, expect, it } from 'vitest';
import { can } from '../can.js';
import { COACHES, MATRIX_ACTORS, matrixRows, STAFF } from '../testing/matrix-actors.js';
import { ASSIGNMENT_OF_COACHED_GROUP, ASSIGNMENT_OF_OTHER_GROUP } from '../testing/m5-resources.js';
import type { Actor } from '../types.js';
import { feedbackCommentsPolicy } from './feedback-comments.js';

const check = can as (actor: Actor, action: string, resource?: unknown) => boolean;

const FAMILY = ['athlete self', 'guardian of'] as const;
const MANAGED = {
  feedbackId: 'feedback-1',
  athleteId: 'athlete-1',
  assignment: ASSIGNMENT_OF_COACHED_GROUP,
};
const UNMANAGED = { ...MANAGED, assignment: ASSIGNMENT_OF_OTHER_GROUP };
const THREAD_OF_MANAGED = [...STAFF, ...COACHES, ...FAMILY];
const THREAD_OF_UNMANAGED = [...STAFF, ...FAMILY];

describe('feedbackComments policy', () => {
  it.each(
    matrixRows({
      'feedbackComments.read': THREAD_OF_MANAGED,
      'feedbackComments.post': THREAD_OF_MANAGED,
    }),
  )(
    '$role → $action on the thread of an assignment they manage: $allowed',
    ({ role, action, allowed }) => {
      expect(check(MATRIX_ACTORS[role], action, MANAGED)).toBe(allowed);
    },
  );

  it.each(
    matrixRows({
      'feedbackComments.read': THREAD_OF_UNMANAGED,
      'feedbackComments.post': THREAD_OF_UNMANAGED,
    }),
  )(
    '$role → $action on the thread of an assignment they do not manage: $allowed',
    ({ role, action, allowed }) => {
      expect(check(MATRIX_ACTORS[role], action, UNMANAGED)).toBe(allowed);
    },
  );

  // Comments are write-once for now (Mateus, 2026-12-02): no edit or delete rule.
  it('declares only read and post', () => {
    expect(Object.keys(feedbackCommentsPolicy.rules).sort()).toEqual(['post', 'read']);
    expect(check(MATRIX_ACTORS.admin, 'feedbackComments.delete', MANAGED)).toBe(false);
  });

  it('denies every thread action, admin included, without a sent answer', () => {
    for (const feedback of [
      undefined,
      null,
      { ...MANAGED, feedbackId: '' },
      { athleteId: 'athlete-1', assignment: ASSIGNMENT_OF_COACHED_GROUP },
    ]) {
      expect(check(MATRIX_ACTORS.admin, 'feedbackComments.read', feedback)).toBe(false);
      expect(check(MATRIX_ACTORS['athlete self'], 'feedbackComments.post', feedback)).toBe(false);
    }
  });
});

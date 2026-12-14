import { describe, expect, it } from 'vitest';
import { can, createCan } from './can.js';
import { definePolicy } from './define-policy.js';
import * as registry from './registry.js';
import type { Actor } from './types.js';

const admin: Actor = {
  userId: 'user-1',
  personId: 'person-1',
  roles: ['admin'],
  derived: { athleteIds: [], guardianOfAthleteIds: [] },
};

describe('can', () => {
  it('denies when there is no actor', () => {
    expect(can(null, 'users.list')).toBe(false);
    expect(can(undefined, 'users.list')).toBe(false);
  });

  it('denies an action no policy declares', () => {
    expect(can(admin, 'users.delete' as 'users.list')).toBe(false);
    expect(can(admin, 'unknown.read' as 'users.list')).toBe(false);
    expect(can(admin, '' as 'users.list')).toBe(false);
  });

  it('denies action names that hit object prototype keys', () => {
    for (const action of ['users.constructor', 'users.__proto__', 'users.toString', 'toString']) {
      expect(can(admin, action as 'users.list')).toBe(false);
    }
  });

  it('denies when a rule that needs a resource receives none at runtime', () => {
    const revoke = can as (actor: Actor, action: string, resource?: unknown) => boolean;
    expect(revoke(admin, 'sessions.revoke')).toBe(false);
    expect(revoke(admin, 'sessions.revoke', null)).toBe(false);
  });

  it('registers every M3 to M9 module exactly once', () => {
    const modules = Object.values(registry).map((policy) => policy.module);
    expect(modules.sort()).toEqual([
      'assignments',
      'athleteCbat',
      'athleteEvents',
      'athleteHealth',
      'athleteLoans',
      'athleteMarks',
      'athleteSocioeconomic',
      'athleteWeek',
      'athletes',
      'attendance',
      'attendanceJustifications',
      'attendanceMonths',
      'audit-logs',
      'calendarFeed',
      'catalogs',
      'coaches',
      'competitionResults',
      'documents',
      'enrollments',
      'eventParticipations',
      'events',
      'feedback',
      'feedbackComments',
      'groups',
      'guardians',
      'inventory',
      'inventoryCategories',
      'inventoryItems',
      'inventoryVariants',
      'loans',
      'personalMarks',
      'pollVotes',
      'postComments',
      'postImages',
      'postLikes',
      'posts',
      'roles',
      'sessions',
      'settings',
      'site',
      'stockMovements',
      'trainingMarks',
      'trainings',
      'travelAuthorizations',
      'users',
    ]);
  });

  it('declares exactly the M6 actions of spec §4.1', () => {
    const actionsOf = (policy: { module: string; rules: object }) =>
      Object.keys(policy.rules).map((rule) => `${policy.module}.${rule}`);
    expect(
      [
        registry.attendancePolicy,
        registry.attendanceJustificationsPolicy,
        registry.attendanceMonthsPolicy,
        registry.settingsPolicy,
      ].flatMap(actionsOf),
    ).toEqual([
      'attendance.open',
      'attendance.mark',
      'attendance.manageAthletes',
      'attendance.read',
      'attendance.readAthlete',
      'attendance.report',
      'attendanceJustifications.submit',
      'attendanceJustifications.read',
      'attendanceJustifications.decide',
      'attendanceJustifications.cancel',
      'attendanceMonths.reopen',
      'attendanceMonths.close',
      'settings.readAttendance',
      'settings.updateAttendance',
      'settings.readCompetitions',
      'settings.updateCompetitions',
      'settings.readFoundation',
      'settings.updateFoundation',
    ]);
  });

  it('declares exactly the M7 actions of spec §4.1', () => {
    const actionsOf = (policy: { module: string; rules: object }) =>
      Object.keys(policy.rules).map((rule) => `${policy.module}.${rule}`);
    expect(
      [
        registry.eventsPolicy,
        registry.eventParticipationsPolicy,
        registry.travelAuthorizationsPolicy,
        registry.competitionResultsPolicy,
        registry.personalMarksPolicy,
        registry.trainingMarksPolicy,
        registry.athleteMarksPolicy,
        registry.athleteCbatPolicy,
        registry.athleteEventsPolicy,
        registry.calendarFeedPolicy,
      ].flatMap(actionsOf),
    ).toEqual([
      'events.list',
      'events.read',
      'events.readTemplate',
      'events.manage',
      'eventParticipations.convoke',
      'eventParticipations.remove',
      'eventParticipations.setDisciplines',
      'eventParticipations.join',
      'eventParticipations.readList',
      'eventParticipations.readChecklist',
      'eventParticipations.rsvp',
      'travelAuthorizations.upload',
      'travelAuthorizations.read',
      'travelAuthorizations.review',
      'travelAuthorizations.reviewQueue',
      'competitionResults.record',
      'competitionResults.update',
      'competitionResults.delete',
      'competitionResults.readEvent',
      'personalMarks.create',
      'personalMarks.update',
      'personalMarks.delete',
      'trainingMarks.review',
      'athleteMarks.read',
      'athleteMarks.setHighlights',
      'athleteCbat.read',
      'athleteCbat.readSusCardNumber',
      'athleteCbat.update',
      'athleteEvents.read',
      'calendarFeed.manage',
    ]);
    expect(Object.keys(registry.trainingsPolicy.rules)).toContain('linkDiscipline');
  });

  it('declares exactly the M8 actions of spec §4.1', () => {
    const actionsOf = (policy: { module: string; rules: object }) =>
      Object.keys(policy.rules).map((rule) => `${policy.module}.${rule}`);
    expect(
      [
        registry.postsPolicy,
        registry.postImagesPolicy,
        registry.postLikesPolicy,
        registry.postCommentsPolicy,
        registry.pollVotesPolicy,
        registry.inventoryCategoriesPolicy,
        registry.inventoryItemsPolicy,
        registry.inventoryVariantsPolicy,
        registry.stockMovementsPolicy,
        registry.loansPolicy,
        registry.athleteLoansPolicy,
        registry.inventoryPolicy,
      ].flatMap(actionsOf),
    ).toEqual([
      'posts.list',
      'posts.read',
      'posts.highlights',
      'posts.unreadCount',
      'posts.markSeen',
      'posts.create',
      'posts.update',
      'posts.delete',
      'posts.pin',
      'posts.makePublic',
      'posts.closeComments',
      'posts.closePoll',
      'postImages.upload',
      'postImages.remove',
      'postImages.read',
      'postLikes.set',
      'postComments.read',
      'postComments.create',
      'postComments.update',
      'postComments.delete',
      'pollVotes.cast',
      'pollVotes.readResults',
      'pollVotes.readVoters',
      'inventoryCategories.list',
      'inventoryCategories.create',
      'inventoryCategories.update',
      'inventoryCategories.deactivate',
      'inventoryCategories.reactivate',
      'inventoryItems.list',
      'inventoryItems.read',
      'inventoryItems.create',
      'inventoryItems.update',
      'inventoryItems.delete',
      'inventoryItems.deactivate',
      'inventoryItems.reactivate',
      'inventoryVariants.create',
      'inventoryVariants.update',
      'inventoryVariants.delete',
      'inventoryVariants.deactivate',
      'inventoryVariants.reactivate',
      'stockMovements.record',
      'stockMovements.list',
      'loans.create',
      'loans.return',
      'loans.markLost',
      'loans.list',
      'athleteLoans.read',
      'inventory.lowStock',
    ]);
  });
});

describe('createCan', () => {
  const fixture = definePolicy('fixture', {
    allowed: () => true,
    truthy: () => 1 as unknown as boolean,
    owner: (actor: Actor, resource: { userId: string }) => resource.userId === actor.userId,
  });

  it('allows only when the rule returns exactly true', () => {
    const check = createCan([fixture]);
    expect(check(admin, 'fixture.allowed')).toBe(true);
    expect(check(admin, 'fixture.truthy')).toBe(false);
  });

  it('passes the resource to the rule', () => {
    const check = createCan([fixture]);
    expect(check(admin, 'fixture.owner', { userId: 'user-1' })).toBe(true);
    expect(check(admin, 'fixture.owner', { userId: 'user-2' })).toBe(false);
  });

  it('refuses two policies for the same module', () => {
    const duplicate = definePolicy('fixture', { other: () => true });
    expect(() => createCan([fixture, duplicate])).toThrow(/fixture/);
  });

  it('refuses a module name with a dot', () => {
    const dotted = definePolicy('a.b', { read: () => true });
    expect(() => createCan([dotted])).toThrow(/a\.b/);
  });
});

// Compile-time checks: `pnpm typecheck` fails if these stop being errors. Never called.
export function typeChecks(actor: Actor): void {
  can(actor, 'users.list');
  can(actor, 'sessions.revoke', { userId: 'user-1' });
  // @ts-expect-error unknown action
  can(actor, 'users.delete');
  // @ts-expect-error sessions rules need the owning user
  can(actor, 'sessions.revoke');
  // @ts-expect-error resource has the wrong shape
  can(actor, 'sessions.list', { id: 'session-1' });
  // @ts-expect-error roles rules need the target role
  can(actor, 'roles.grant');
  // @ts-expect-error not a stored role
  can(actor, 'roles.grant', { role: 'athlete' });
  can(actor, 'catalogs.read');
  can(actor, 'athletes.list');
  can(actor, 'athleteHealth.read', { athleteId: 'athlete-1' });
  can(actor, 'documents.review');
  // @ts-expect-error athlete-scoped rules need the loaded athlete
  can(actor, 'athletes.read');
  // @ts-expect-error tiers need the loaded athlete too
  can(actor, 'athleteSocioeconomic.read');
  // @ts-expect-error the athlete is identified by `athleteId`
  can(actor, 'athleteHealth.update', { id: 'athlete-1' });
  can(actor, 'athletes.pick');
  can(actor, 'groups.update', { groupId: 'group-1', coaches: [{ userId: 'u', role: 'lead' }] });
  // @ts-expect-error group rules need the loaded group with its coaches, not just its id
  can(actor, 'groups.update', { groupId: 'group-1' });
  // @ts-expect-error not a group coach role
  can(actor, 'groups.deactivate', { groupId: 'g', coaches: [{ userId: 'u', role: 'owner' }] });
  can(actor, 'assignments.create', { kind: 'athlete', athleteId: 'athlete-1' });
  // @ts-expect-error assignment rules need the loaded assignment
  can(actor, 'assignments.update');
  // @ts-expect-error a training read needs the reach list, even empty
  can(actor, 'trainings.read', { trainingId: 't', ownerUserId: 'u' });
  const event = {
    eventId: 'e',
    access: 'open',
    cancelled: false,
    participantAthleteIds: [],
  } as const;
  const participation = {
    participationId: 'p',
    eventId: 'e',
    access: 'open',
    athleteId: 'a',
  } as const;
  can(actor, 'events.read', event);
  can(actor, 'events.manage');
  // @ts-expect-error an event read needs the participant list, even empty
  can(actor, 'events.read', { eventId: 'e', access: 'open', cancelled: false });
  // @ts-expect-error not an event access
  can(actor, 'events.read', { ...event, access: 'private' });
  can(actor, 'travelAuthorizations.upload', participation);
  // @ts-expect-error a result edit needs who entered it
  can(actor, 'competitionResults.update', participation);
  can(actor, 'competitionResults.update', { ...participation, enteredAs: 'family' });
  // @ts-expect-error not a mark author
  can(actor, 'personalMarks.update', { athleteId: 'a', enteredAs: 'coach' });
  can(actor, 'attendance.open', { kind: 'event', eventId: 'e' });
  can(actor, 'attendance.mark', { kind: 'event', sessionId: 's', eventId: 'e' });
  // @ts-expect-error an event roll call needs its event
  can(actor, 'attendance.mark', { kind: 'event', sessionId: 's' });
  can(actor, 'calendarFeed.manage');
  const post = {
    postId: 'p',
    authorUserId: 'u',
    deletedAt: null,
    targets: [{ kind: 'everyone' }],
  } as const;
  can(actor, 'posts.list');
  can(actor, 'posts.read', post);
  can(actor, 'posts.create', { targets: [{ kind: 'everyone' }] });
  // @ts-expect-error post reads need the loaded post
  can(actor, 'posts.read');
  // @ts-expect-error poll vote needs pollOpen
  can(actor, 'pollVotes.cast', post);
  can(actor, 'pollVotes.cast', { ...post, pollOpen: true });
  // @ts-expect-error poll results need actorHasVoted
  can(actor, 'pollVotes.readResults', { ...post, pollOpen: true });
  can(actor, 'pollVotes.readResults', { ...post, pollOpen: true, actorHasVoted: false });
  can(actor, 'pollVotes.readVoters', post);
  can(actor, 'inventory.lowStock');
  can(actor, 'athleteLoans.read', { athleteId: 'a' });
  // @ts-expect-error athlete loans need the loaded athlete
  can(actor, 'athleteLoans.read');
}

import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { errorOf, feedbackFixtures, type Caller } from '../../../test/helpers/feedback-fixtures.js';
import { testConfig } from '../../../test/helpers/test-config.js';
import { startTestDatabase, type TestDatabase } from '../../../test/helpers/test-database.js';
import { buildApp } from '../../app.js';
import { createDb, type DbConnection } from '../../db/client.js';
import {
  athleteGuardians,
  athletes,
  eventParticipations,
  events,
  files,
  people,
  travelAuthorizations,
} from '../../db/schema/index.js';
import {
  countPendingQueue,
  pendingQueue,
} from '../travel-authorizations/travel-authorizations.repository.js';
import { participationsWithEvents } from './events.repository.js';

// The agenda events of one athlete and the panel notices (M7 spec §5, M7-D12, D14; DEV-234).

let database: TestDatabase;
let connection: DbConnection;
let app: FastifyInstance;
const db = () => connection.db;

/** 12:00 in Rio Verde on Tue 8 December 2026. */
const NOW = new Date('2026-12-08T15:00:00Z');
const UNKNOWN = '99999999-9999-4999-8999-999999999999';

const f = feedbackFixtures(db, () => app, 'agenda');
const { call, caller } = f;

let staff: Caller;

beforeAll(async () => {
  database = await startTestDatabase();
  connection = createDb(database.url);
  app = await buildApp({ config: testConfig(database.url), db: connection.db, now: () => NOW });
  staff = await caller(['management']);
});

afterAll(async () => {
  await app.close();
  await connection.close();
  await database.stop();
});

type NewEvent = Partial<typeof events.$inferInsert>;

/** An exclusive meeting on Sat 12 Dec, not started, asking for no term. */
async function insertEvent(values: NewEvent = {}): Promise<string> {
  const [row] = await db()
    .insert(events)
    .values({
      title: 'Reunião de pais',
      type: 'meeting',
      access: 'exclusive',
      startsAt: new Date('2026-12-12T11:00:00Z'),
      endsAt: new Date('2026-12-12T20:00:00Z'),
      createdBy: staff.userId,
      ...values,
    })
    .returning({ id: events.id });
  return row!.id;
}

const span = (from: string, to: string): NewEvent => ({
  startsAt: new Date(from),
  endsAt: new Date(to),
});
/** Today from 08:00 to 17:00 Rio Verde: started at NOW. */
const TODAY = span('2026-12-08T11:00:00Z', '2026-12-08T20:00:00Z');
/** Mon 7 to Thu 10 Dec: started, last day not over. */
const RUNNING = span('2026-12-07T11:00:00Z', '2026-12-10T20:00:00Z');
/** Sun 6 Dec only: over. */
const ENDED = span('2026-12-06T11:00:00Z', '2026-12-06T20:00:00Z');
const TOMORROW = span('2026-12-09T11:00:00Z', '2026-12-09T20:00:00Z');
const TERM: NewEvent = { requiresTravelAuthorization: true };
const CANCELLED = (): NewEvent => ({
  cancelledAt: NOW,
  cancelledBy: staff.userId,
  cancelReason: 'Chuva',
});

type Participation = Partial<typeof eventParticipations.$inferInsert>;

async function participate(eventId: string, athleteId: string, values: Participation = {}) {
  const [row] = await db()
    .insert(eventParticipations)
    .values({ eventId, athleteId, origin: 'convoked', addedBy: staff.userId, ...values })
    .returning({ id: eventParticipations.id });
  return row!.id;
}

/** An event with a participation of the athlete. */
async function convoked(athleteId: string, event: NewEvent = {}, values: Participation = {}) {
  const eventId = await insertEvent(event);
  return { eventId, participationId: await participate(eventId, athleteId, values) };
}

async function setPerson(athleteId: string, values: Partial<typeof people.$inferInsert>) {
  const [row] = await db()
    .select({ personId: athletes.personId })
    .from(athletes)
    .where(eq(athletes.id, athleteId));
  await db().update(people).set(values).where(eq(people.id, row!.personId));
}

async function storedVersion(
  participationId: string,
  version: number,
  status: 'pending' | 'approved' | 'resubmit_requested',
) {
  const [file] = await db()
    .insert(files)
    .values({
      storageKey: `files/${randomUUID()}`,
      bucket: 'local',
      originalName: 'Termo.pdf',
      mimeType: 'application/pdf',
      sizeBytes: 1,
      kind: 'travel_authorization',
      uploadedBy: staff.userId,
    })
    .returning({ id: files.id });
  await db()
    .insert(travelAuthorizations)
    .values({
      participationId,
      version,
      status,
      fileId: file!.id,
      uploadedBy: staff.userId,
      ...(status === 'pending' ? {} : { reviewedBy: staff.userId, reviewedAt: NOW }),
      ...(status === 'resubmit_requested' ? { reviewNote: 'Assinatura ilegível' } : {}),
    });
}

/** A minor athlete (born 2012) with a login and a linked guardian. */
async function family() {
  const athlete = await f.athleteCaller();
  const guardian = await f.guardianOf(athlete.athleteId);
  return { athlete, guardian, athleteId: athlete.athleteId };
}

async function coachOf(athleteId: string): Promise<Caller> {
  const coach = await caller(['coach']);
  await f.addMember(await f.createGroup(coach), athleteId);
  return coach;
}

interface AgendaEvent {
  id: string;
  participation: { id: string; origin: string; rsvp: string } | null;
  canJoin: boolean;
  canAnswer: boolean;
  canUpload: boolean;
  authorization: { status: string; overdue: boolean } | null;
  isNew: boolean;
  cancelledAt: string | null;
}

const DECEMBER = 'from=2026-12-01&to=2026-12-31';

const agenda = (athleteId: string, who: Caller | null, query = DECEMBER) =>
  call('GET', `/api/athletes/${athleteId}/events?${query}`, who);

/** The agenda rows of `ids` only: other tests leave open events behind. */
async function agendaRows(athleteId: string, who: Caller, ids: string[], query = DECEMBER) {
  const response = await agenda(athleteId, who, query);
  expect(response.statusCode).toBe(200);
  return response.json<{ events: AgendaEvent[] }>().events.filter((e) => ids.includes(e.id));
}

const idsOf = (rows: { id: string }[]) => rows.map((row) => row.id).sort();

interface NoticeItem {
  participationId: string;
  event: { id: string; cancelledAt: string | null };
}

interface Notices {
  athletes: {
    athleteId: string;
    name: string;
    actions: (NoticeItem & { kind: 'rsvp' | 'travel_authorization' })[];
    unseen: NoticeItem[];
    today: (NoticeItem & { rsvp: string })[];
  }[];
  authorizationsToReview: number | null;
}

async function notices(who: Caller): Promise<Notices> {
  const response = await call('GET', '/api/me/event-notices', who);
  expect(response.statusCode).toBe(200);
  return response.json<Notices>();
}

async function noticesOf(who: Caller, athleteId: string) {
  const found = (await notices(who)).athletes.find((a) => a.athleteId === athleteId);
  expect(found).toBeDefined();
  return found!;
}

const actionKeys = (actions: Notices['athletes'][number]['actions']) =>
  actions.map((a) => `${a.kind}:${a.event.id}`).sort();

describe('GET /athletes/:id/events', () => {
  it('lists the participations with any answer and the open events without one', async () => {
    const { athlete, guardian, athleteId } = await family();
    const sibling = await f.createAthlete();
    const yes = await convoked(athleteId, {}, { rsvp: 'yes' });
    const no = await convoked(athleteId, {}, { rsvp: 'no' });
    const open = await insertEvent({ access: 'open' });
    const openCancelled = await insertEvent({ access: 'open', ...CANCELLED() });
    const hidden = await insertEvent();
    const siblingOnly = await convoked(sibling, {});
    const all = [yes.eventId, no.eventId, open, openCancelled, hidden, siblingOnly.eventId];
    const expected = [yes.eventId, no.eventId, open, openCancelled].sort();
    const coach = await coachOf(athleteId);

    // Exclusive events show only through this athlete's participation, whoever reads.
    for (const who of [athlete, guardian, coach, staff]) {
      expect(idsOf(await agendaRows(athleteId, who, all))).toEqual(expected);
    }

    const rows = await agendaRows(athleteId, guardian, [yes.eventId, open, openCancelled]);
    const row = (id: string) => rows.find((r) => r.id === id)!;
    expect(row(yes.eventId).participation).toEqual({
      id: yes.participationId,
      origin: 'convoked',
      rsvp: 'yes',
    });
    expect(row(yes.eventId)).toMatchObject({ canJoin: false, canAnswer: true });
    expect(row(open)).toMatchObject({
      participation: null,
      canJoin: true,
      canAnswer: false,
      isNew: false,
    });
    expect(row(openCancelled)).toMatchObject({ canJoin: false });
    expect(row(openCancelled).cancelledAt).not.toBeNull();
  });

  it('gives each caller only the actions they may take', async () => {
    const { athlete, guardian, athleteId } = await family();
    const { eventId } = await convoked(athleteId, TERM);
    const started = await convoked(athleteId, RUNNING);
    const open = await insertEvent({ access: 'open' });

    const [asGuardian] = await agendaRows(athleteId, guardian, [eventId]);
    expect(asGuardian).toMatchObject({ canAnswer: true, canUpload: true });
    const [asAthlete] = await agendaRows(athleteId, athlete, [eventId]);
    expect(asAthlete).toMatchObject({ canAnswer: true, canUpload: false });
    // The family answers until the start.
    const [late] = await agendaRows(athleteId, guardian, [started.eventId]);
    expect(late).toMatchObject({ canAnswer: false });
    // Staff do not join for an athlete.
    const [forStaff] = await agendaRows(athleteId, staff, [open]);
    expect(forStaff).toMatchObject({ canJoin: false });
  });

  it('shows the authorization state when required, never to a coach', async () => {
    const { athlete, guardian, athleteId } = await family();
    const coach = await coachOf(athleteId);
    const missing = await convoked(athleteId, TERM);
    const sent = await convoked(athleteId, TERM, { rsvp: 'yes' });
    await storedVersion(sent.participationId, 1, 'resubmit_requested');
    await storedVersion(sent.participationId, 2, 'approved');
    const refused = await convoked(athleteId, TERM, { rsvp: 'no' });
    const notAsked = await convoked(athleteId);
    const ids = [missing.eventId, sent.eventId, refused.eventId, notAsked.eventId];

    for (const who of [athlete, guardian, staff]) {
      const rows = await agendaRows(athleteId, who, ids);
      const state = (id: string) => rows.find((r) => r.id === id)!.authorization;
      expect(state(missing.eventId)).toEqual({ status: 'missing', overdue: false });
      expect(state(sent.eventId)).toEqual({ status: 'approved', overdue: false });
      expect(state(refused.eventId)).toBeNull();
      expect(state(notAsked.eventId)).toBeNull();
    }
    const asCoach = await agendaRows(athleteId, coach, ids);
    expect(asCoach).toHaveLength(4);
    expect(asCoach.map((r) => [r.authorization, r.canUpload])).toEqual(
      Array.from({ length: 4 }, () => [null, false]),
    );
  });

  it('marks a participation "Nova" until the caller opens the event', async () => {
    const { athlete, guardian, athleteId } = await family();
    const { eventId } = await convoked(athleteId);

    expect((await agendaRows(athleteId, guardian, [eventId]))[0]!.isNew).toBe(true);
    expect((await call('POST', `/api/events/${eventId}/seen`, guardian)).statusCode).toBe(204);
    expect((await agendaRows(athleteId, guardian, [eventId]))[0]!.isNew).toBe(false);
    expect((await agendaRows(athleteId, athlete, [eventId]))[0]!.isNew).toBe(true);
  });

  it('takes the events that touch the Rio Verde days of the range', async () => {
    const { guardian, athleteId } = await family();
    const at = async (from: string, to: string) =>
      (await convoked(athleteId, span(from, to))).eventId;
    // Ends at 00:00 of 10 Mar: its last day is the 9th.
    const before = await at('2027-03-09T20:00:00Z', '2027-03-10T03:00:00Z');
    const crossing = await at('2027-03-09T20:00:00Z', '2027-03-10T04:00:00Z');
    const lastDay = await at('2027-03-12T02:00:00Z', '2027-03-12T02:30:00Z');
    const after = await at('2027-03-12T03:00:00Z', '2027-03-12T04:00:00Z');

    const rows = await agendaRows(
      athleteId,
      guardian,
      [before, crossing, lastDay, after],
      'from=2027-03-10&to=2027-03-11',
    );
    expect(rows.map((r) => r.id)).toEqual([crossing, lastDay]);
  });

  it('refuses a range over 62 days or a bad one', async () => {
    const { guardian, athleteId } = await family();
    // 1 Jan to 3 Mar 2027 is 62 days.
    const longest = await agenda(athleteId, guardian, 'from=2027-01-01&to=2027-03-03');
    expect(longest.statusCode).toBe(200);
    expect(longest.headers['cache-control']).toBe('no-store');
    const tooLong = await agenda(athleteId, guardian, 'from=2027-01-01&to=2027-03-04');
    expect(tooLong.statusCode).toBe(400);
    expect(errorOf(tooLong).code).toBe('range_too_long');

    for (const query of [
      'from=2027-01-02&to=2027-01-01',
      'from=2027-01-01',
      'to=2027-01-01',
      'from=2027-02-30&to=2027-03-01',
      'from=9999-12-01&to=9999-12-31',
    ]) {
      const response = await agenda(athleteId, guardian, query);
      expect(response.statusCode, query).toBe(400);
      expect(errorOf(response).code, query).toBe('validation_failed');
    }
  });

  it('answers 401 without a session and 404 to who may not read the athlete', async () => {
    const { athleteId } = await family();
    await convoked(athleteId);
    expect((await agenda(athleteId, null)).statusCode).toBe(401);

    const otherFamily = await family();
    const otherCoach = await coachOf(otherFamily.athleteId);
    for (const who of [otherFamily.athlete, otherFamily.guardian, otherCoach, await caller()]) {
      const response = await agenda(athleteId, who);
      expect(response.statusCode).toBe(404);
      expect(errorOf(response).code).toBe('athlete_not_found');
    }
    expect((await agenda(UNKNOWN, staff)).statusCode).toBe(404);
  });

  it('answers 404 for a deleted athlete', async () => {
    const { guardian, athleteId } = await family();
    await setPerson(athleteId, { deletedAt: NOW });
    expect((await agenda(athleteId, guardian)).statusCode).toBe(404);
    expect((await agenda(athleteId, staff)).statusCode).toBe(404);
  });
});

describe('GET /me/event-notices', () => {
  it('asks for an answer on events not cancelled and not started', async () => {
    const { guardian, athleteId } = await family();
    const pending = await convoked(athleteId);
    await convoked(athleteId, {}, { rsvp: 'yes' });
    await convoked(athleteId, {}, { rsvp: 'no' });
    await convoked(athleteId, TODAY);
    await convoked(athleteId, ENDED);
    await convoked(athleteId, CANCELLED());
    await insertEvent({ access: 'open' });

    const found = await noticesOf(guardian, athleteId);
    expect(actionKeys(found.actions)).toEqual([`rsvp:${pending.eventId}`]);
    expect(found.actions[0]).toMatchObject({
      participationId: pending.participationId,
      event: { id: pending.eventId },
    });
  });

  it("asks for a missing or refused authorization until the event's last day ends", async () => {
    const { athlete, guardian, athleteId } = await family();
    const yes: Participation = { rsvp: 'yes' };
    const missing = await convoked(athleteId, TERM, yes);
    const refused = await convoked(athleteId, TERM, yes);
    await storedVersion(refused.participationId, 1, 'resubmit_requested');
    const running = await convoked(athleteId, { ...TERM, ...RUNNING }, yes);
    const waiting = await convoked(athleteId, TERM, yes);
    await storedVersion(waiting.participationId, 1, 'resubmit_requested');
    await storedVersion(waiting.participationId, 2, 'pending');
    const approved = await convoked(athleteId, TERM, yes);
    await storedVersion(approved.participationId, 1, 'approved');
    await convoked(athleteId, { ...TERM, ...ENDED }, yes);
    await convoked(athleteId, { ...TERM, ...CANCELLED() }, yes);
    await convoked(athleteId, TERM, { rsvp: 'no' });
    const unanswered = await convoked(athleteId, TERM);

    const expected = [
      `travel_authorization:${missing.eventId}`,
      `travel_authorization:${refused.eventId}`,
      `travel_authorization:${running.eventId}`,
      `travel_authorization:${unanswered.eventId}`,
      `rsvp:${unanswered.eventId}`,
    ].sort();
    expect(actionKeys((await noticesOf(guardian, athleteId)).actions)).toEqual(expected);
    expect(actionKeys((await noticesOf(athlete, athleteId)).actions)).toEqual(expected);

    // An adult on the start date owes no term.
    await setPerson(athleteId, { birthDate: '2000-01-01' });
    expect(actionKeys((await noticesOf(guardian, athleteId)).actions)).toEqual([
      `rsvp:${unanswered.eventId}`,
    ]);
  });

  it('counts a participation as new until this user opens the event', async () => {
    const { athlete, guardian, athleteId } = await family();
    const { eventId, participationId } = await convoked(athleteId);
    await insertEvent({ access: 'open' });
    const unseen = async (who: Caller) =>
      (await noticesOf(who, athleteId)).unseen.map((u) => [u.event.id, u.participationId]);

    expect(await unseen(guardian)).toEqual([[eventId, participationId]]);
    expect((await call('POST', `/api/events/${eventId}/seen`, guardian)).statusCode).toBe(204);
    expect(await unseen(guardian)).toEqual([]);
    expect(await unseen(athlete)).toEqual([[eventId, participationId]]);
  });

  it('counts as new only events not cancelled whose last day has not ended', async () => {
    const { guardian, athleteId } = await family();
    const running = await convoked(athleteId, RUNNING);
    // Ended at 09:00 Rio Verde today: the last day itself is not over.
    const earlier = await convoked(athleteId, span('2026-12-08T11:00:00Z', '2026-12-08T12:00:00Z'));
    // 22:00 to 23:00 of 7 Dec in Rio Verde, already 8 Dec in UTC.
    const lastNight = await convoked(
      athleteId,
      span('2026-12-08T01:00:00Z', '2026-12-08T02:00:00Z'),
    );
    const past = await convoked(athleteId, ENDED);
    const cancelled = await convoked(athleteId, CANCELLED());

    const unseen = (await noticesOf(guardian, athleteId)).unseen.map((u) => u.event.id);
    expect(unseen.sort()).toEqual([running.eventId, earlier.eventId].sort());

    const rows = await agendaRows(
      athleteId,
      guardian,
      [running, earlier, lastNight, past, cancelled].map((c) => c.eventId),
    );
    expect(Object.fromEntries(rows.map((r) => [r.id, r.isNew]))).toEqual({
      [running.eventId]: true,
      [earlier.eventId]: true,
      [lastNight.eventId]: false,
      [past.eventId]: false,
      [cancelled.eventId]: false,
    });
  });

  it("lists today's events the athlete did not refuse", async () => {
    const { guardian, athleteId } = await family();
    const today = await convoked(athleteId, TODAY, { rsvp: 'yes' });
    const running = await convoked(athleteId, RUNNING);
    const cancelled = await convoked(athleteId, { ...TODAY, ...CANCELLED() });
    await convoked(athleteId, TODAY, { rsvp: 'no' });
    await convoked(athleteId, ENDED);
    await convoked(athleteId, TOMORROW);
    await insertEvent({ access: 'open', ...TODAY });

    const found = (await noticesOf(guardian, athleteId)).today;
    expect(found.map((t) => t.event.id).sort()).toEqual(
      [today.eventId, running.eventId, cancelled.eventId].sort(),
    );
    expect(found.find((t) => t.event.id === today.eventId)).toMatchObject({
      participationId: today.participationId,
      rsvp: 'yes',
    });
    expect(found.find((t) => t.event.id === cancelled.eventId)!.event.cancelledAt).not.toBeNull();
  });

  it('keeps each athlete the user acts for apart, and nobody else', async () => {
    const { guardian, athleteId } = await family();
    const sibling = await f.createAthlete();
    const idle = await f.createAthlete();
    await db()
      .insert(athleteGuardians)
      .values(
        [sibling, idle].map((id) => ({
          athleteId: id,
          guardianPersonId: guardian.personId,
          relationship: 'mother' as const,
        })),
      );
    const mine = await convoked(athleteId);
    const theirs = await convoked(sibling);
    const other = await family();
    await convoked(other.athleteId, TODAY);

    const found = await notices(guardian);
    expect(found.athletes.map((a) => a.athleteId).sort()).toEqual(
      [athleteId, sibling, idle].sort(),
    );
    const of = (id: string) => found.athletes.find((a) => a.athleteId === id)!;
    expect(of(athleteId).unseen.map((u) => u.event.id)).toEqual([mine.eventId]);
    expect(of(sibling).unseen.map((u) => u.event.id)).toEqual([theirs.eventId]);
    expect(of(idle)).toMatchObject({ actions: [], unseen: [], today: [] });

    await setPerson(sibling, { deletedAt: NOW });
    expect((await notices(guardian)).athletes.map((a) => a.athleteId).sort()).toEqual(
      [athleteId, idle].sort(),
    );
  });

  it('counts the authorizations to review for management only', async () => {
    const count = async () => (await notices(staff)).authorizationsToReview!;
    const before = await count();
    const { athlete, guardian, athleteId } = await family();
    const coach = await coachOf(athleteId);
    const waiting = await convoked(athleteId, TERM);
    await storedVersion(waiting.participationId, 1, 'pending');
    const decided = await convoked(athleteId, TERM);
    await storedVersion(decided.participationId, 1, 'pending');
    await storedVersion(decided.participationId, 2, 'approved');
    const cancelled = await convoked(athleteId, { ...TERM, ...CANCELLED() });
    await storedVersion(cancelled.participationId, 1, 'pending');
    const gone = await f.createAthlete();
    const removed = await convoked(gone, TERM);
    await storedVersion(removed.participationId, 1, 'pending');
    await setPerson(gone, { deletedAt: NOW });

    expect(await count()).toBe(before + 1);
    expect((await notices(await caller(['admin']))).authorizationsToReview).toBe(before + 1);
    for (const who of [athlete, guardian, coach, await caller()]) {
      expect((await notices(who)).authorizationsToReview).toBeNull();
    }
    // A coach or a user with no athlete gets no athlete rows.
    expect((await notices(coach)).athletes).toEqual([]);
    expect((await notices(staff)).athletes).toEqual([]);
  });

  it('leaves an old event and a past event out of the read, with the same answers', async () => {
    const { guardian, athleteId } = await family();
    const running = await convoked(athleteId, RUNNING);
    const today = await convoked(athleteId, TODAY, { rsvp: 'yes' });
    // Ends 00:00 of today: its last day was yesterday, so it is over.
    const midnight = await convoked(
      athleteId,
      span('2026-12-07T23:00:00Z', '2026-12-08T03:00:00Z'),
    );
    const past = await convoked(athleteId, ENDED);
    const old = await convoked(athleteId, span('2024-03-02T11:00:00Z', '2024-03-02T20:00:00Z'));
    const cancelled = await convoked(athleteId, { ...TOMORROW, ...CANCELLED() });
    const cancelledToday = await convoked(athleteId, { ...TODAY, ...CANCELLED() });

    const read = await participationsWithEvents(db(), [athleteId], NOW);
    expect(read.map((row) => row.event.id).sort()).toEqual(
      [running.eventId, today.eventId, cancelledToday.eventId].sort(),
    );

    const found = await noticesOf(guardian, athleteId);
    const shown = [...found.actions, ...found.unseen, ...found.today].map((n) => n.event.id);
    for (const hidden of [midnight, past, old, cancelled]) {
      expect(shown).not.toContain(hidden.eventId);
    }
    expect(found.unseen.map((u) => u.event.id).sort()).toEqual(
      [running.eventId, today.eventId].sort(),
    );
    expect(found.today.map((t) => t.event.id).sort()).toEqual(
      [running.eventId, today.eventId, cancelledToday.eventId].sort(),
    );
  });

  it('counts the pending authorizations in SQL as the queue lists them', async () => {
    const { athleteId } = await family();
    const before = await countPendingQueue(db());
    expect(before).toBe((await pendingQueue(db())).length);
    const waiting = await convoked(athleteId, TERM);
    await storedVersion(waiting.participationId, 1, 'pending');
    const decided = await convoked(athleteId, TERM);
    await storedVersion(decided.participationId, 1, 'pending');
    await storedVersion(decided.participationId, 2, 'approved');
    const cancelled = await convoked(athleteId, { ...TERM, ...CANCELLED() });
    await storedVersion(cancelled.participationId, 1, 'pending');
    const gone = await f.createAthlete();
    const removed = await convoked(gone, TERM);
    await storedVersion(removed.participationId, 1, 'pending');
    await setPerson(gone, { deletedAt: NOW });

    expect(await countPendingQueue(db())).toBe(before + 1);
    expect(await countPendingQueue(db())).toBe((await pendingQueue(db())).length);
  });

  it('answers 401 without a session', async () => {
    expect((await call('GET', '/api/me/event-notices', null)).statusCode).toBe(401);
  });
});

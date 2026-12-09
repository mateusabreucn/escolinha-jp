import {
  can,
  evaluateTravelAuthorization,
  eventFirstDay,
  eventLastDay,
  eventLastDayEnded,
  eventStarted,
  localDay,
  startOfLocalDay,
  travelAuthorizationRequired,
  type Actor,
} from '@escolinha/shared';
import { HttpError, notFound } from '../../http/errors.js';
import { countPendingQueue } from '../travel-authorizations/travel-authorizations.repository.js';
import {
  familyAthletes,
  latestAuthorizationStatuses,
  listEventsBetween,
  participationsOf,
  participationsWithEvents,
  seenEventIds,
} from './events.repository.js';
import { MAX_AGENDA_DAYS, type AthleteAgenda, type EventNotices } from './events.schemas.js';
import { actedFor, athleteStanding, eventFields, type EventsDeps } from './events.service.js';

// The agenda of one athlete and the panel notices (M7-D12, D14). No email: these two routes are
// how a family learns what waits for an answer.

const DAY_MS = 86_400_000;

/** `day` (`YYYY-MM-DD`) plus `count` calendar days. */
const addDays = (day: string, count: number) =>
  new Date(Date.parse(`${day}T00:00:00Z`) + count * DAY_MS).toISOString().slice(0, 10);

/**
 * Whether a never opened event still counts as new (M7-D12): not cancelled, last Rio Verde day not
 * over. The Agenda shows one week at a time, so an older one would keep the badge on for good.
 */
const canBeNew = (event: { cancelledAt: Date | null; endsAt: Date }, now: Date) =>
  event.cancelledAt === null && !eventLastDayEnded(event, now);

/**
 * `GET /athletes/:id/events` (M7-D14): management, admin, the athlete, linked guardians and a
 * coach of the athlete (`athleteEvents.read`); 404 for anyone else. The events touching the days
 * `from` to `to`: the athlete's participations (any answer) and the open events without one. An
 * exclusive event appears only through this athlete's participation, also for staff. The travel
 * authorization state goes only to who may read it, never to a coach.
 */
export async function athleteAgenda(
  deps: EventsDeps,
  actor: Actor,
  athleteId: string,
  { from, to }: { from: string; to: string },
): Promise<AthleteAgenda> {
  const [athlete] = await familyAthletes(deps.db, [athleteId]);
  if (!athlete || !can(actor, 'athleteEvents.read', { athleteId })) {
    throw notFound('athlete_not_found', 'Atleta não encontrado.');
  }
  const end = addDays(to, 1);
  if (end > addDays(from, MAX_AGENDA_DAYS)) {
    throw new HttpError(
      400,
      'range_too_long',
      `Escolha um período de no máximo ${MAX_AGENDA_DAYS} dias.`,
    );
  }

  const rows = await listEventsBetween(
    deps.db,
    startOfLocalDay(from),
    startOfLocalDay(end),
    undefined,
  );
  const own = new Map(
    (
      await participationsOf(
        deps.db,
        rows.map((row) => row.id),
        [athleteId],
      )
    ).map((participation) => [participation.eventId, participation]),
  );
  const listed = rows.filter((row) => row.access === 'open' || own.has(row.id));
  const latest = await latestAuthorizationStatuses(
    deps.db,
    [...own.values()].map((participation) => participation.id),
  );
  const seen = await seenEventIds(deps.db, actor.userId, [...own.keys()]);
  const now = deps.now();

  return {
    athleteId,
    from,
    to,
    events: listed.map((row) => {
      const participation = own.get(row.id) ?? null;
      const status = participation ? latest.get(participation.id) : undefined;
      let authorization = null;
      if (
        participation &&
        can(actor, 'travelAuthorizations.read', {
          athleteId,
          eventId: row.id,
          access: row.access,
          participationId: participation.id,
        })
      ) {
        const state = evaluateTravelAuthorization(
          row,
          athlete.birthDate,
          participation.rsvp,
          status ?? null,
          now,
        );
        if (state.required) authorization = { status: state.status, overdue: state.overdue };
      }
      return {
        ...eventFields(row),
        ...athleteStanding(actor, row, athlete, participation, status, now),
        authorization,
        isNew: participation !== null && !seen.has(row.id) && canBeNew(row, now),
      };
    }),
  };
}

/**
 * `GET /me/event-notices` (M7-D12): scoped to the athletes the caller acts for, so no other
 * family's participation is ever read. Management and admin also get the size of the review queue.
 */
export async function eventNotices(deps: EventsDeps, actor: Actor): Promise<EventNotices> {
  const now = deps.now();
  const athletes = await familyAthletes(deps.db, actedFor(actor));
  const participations = await participationsWithEvents(
    deps.db,
    athletes.map((athlete) => athlete.id),
    now,
  );
  const latest = await latestAuthorizationStatuses(
    deps.db,
    participations.map((participation) => participation.id),
  );
  const seen = await seenEventIds(
    deps.db,
    actor.userId,
    participations.map((participation) => participation.event.id),
  );
  const today = localDay(now);

  return {
    athletes: athletes.map((athlete) => {
      const result: EventNotices['athletes'][number] = {
        athleteId: athlete.id,
        name: athlete.name,
        actions: [],
        unseen: [],
        today: [],
      };
      for (const { id, athleteId, rsvp, event } of participations) {
        if (athleteId !== athlete.id) continue;
        const notice = { participationId: id, event: eventFields(event) };
        const open = event.cancelledAt === null;
        if (open && rsvp === 'pending' && !eventStarted(event, now)) {
          result.actions.push({ kind: 'rsvp', ...notice });
        }
        const status = latest.get(id);
        if (
          open &&
          travelAuthorizationRequired(event, athlete.birthDate, rsvp) &&
          (status === undefined || status === 'resubmit_requested') &&
          !eventLastDayEnded(event, now)
        ) {
          result.actions.push({ kind: 'travel_authorization', ...notice });
        }
        if (!seen.has(event.id) && canBeNew(event, now)) result.unseen.push(notice);
        if (rsvp !== 'no' && eventFirstDay(event) <= today && today <= eventLastDay(event)) {
          result.today.push({ rsvp, ...notice });
        }
      }
      return result;
    }),
    authorizationsToReview: can(actor, 'travelAuthorizations.reviewQueue')
      ? await countPendingQueue(deps.db)
      : null,
  };
}

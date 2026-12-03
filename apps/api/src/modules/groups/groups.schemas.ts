import { ATHLETE_STATUSES, GROUP_COACH_ROLES } from '@escolinha/shared';
import { z } from 'zod';
import { noNul } from '../../http/schemas.js';

export const groupIdParamsSchema = z.object({ id: z.uuid() });
export const groupMemberParamsSchema = z.object({ id: z.uuid(), athleteId: z.uuid() });

const refSchema = z.object({ id: z.uuid(), name: z.string() });

const groupCoachRoleSchema = z.enum(GROUP_COACH_ROLES);

/** The most athletes one request may add; a roster is a few dozen people. */
export const MAX_MEMBERS_PER_REQUEST = 100;
const MAX_MODALITIES = 30;
const MAX_COACHES = 30;

// Coaches

/** An active user who holds the coach role. `id` is the coach profile id (`coaches.id`). */
export const coachSchema = z.object({ id: z.uuid(), name: z.string() }).meta({ id: 'Coach' });

export const coachListSchema = z.array(coachSchema);

// Groups

export const groupCoachSchema = z
  .object({
    /** The coach profile id: what `PUT /groups/:id/coaches` takes. */
    coachId: z.uuid(),
    /** The coach's user, to match the logged-in user or a training's owner. */
    userId: z.uuid(),
    name: z.string(),
    role: groupCoachRoleSchema,
    /** False for a coach who lost the role or is inactive: kept on the group until removed. */
    active: z.boolean(),
  })
  .meta({ id: 'GroupCoach' });

/** A group with its hints and coaches. List rows and the detail share this shape. */
export const groupSchema = z
  .object({
    id: z.uuid(),
    name: z.string(),
    color: z.string().nullable(),
    active: z.boolean(),
    recommendedLevel: refSchema.nullable(),
    recommendedCategory: refSchema.nullable(),
    modalities: z.array(refSchema),
    coaches: z.array(groupCoachSchema),
    /** Athletes with an open membership. */
    memberCount: z.number().int(),
    createdAt: z.iso.datetime(),
  })
  .meta({ id: 'Group' });

export const groupListSchema = z.array(groupSchema);

export const groupListQuerySchema = z.object({
  /** Part of the name. */
  search: noNul(z.string().trim().max(120)).optional(),
  /** Deactivated groups leave the default list (M5-D16). */
  active: z.enum(['true', 'false', 'all']).default('true'),
  /** Only the groups the caller coaches. */
  mine: z.enum(['true', 'false']).default('false'),
});

const nameSchema = noNul(z.string().trim().min(1).max(120));
const colorSchema = z
  .string()
  .regex(/^#[0-9a-fA-F]{6}$/, 'a colour as #RRGGBB')
  .nullable();
const modalityIdsSchema = z
  .array(z.uuid())
  .max(MAX_MODALITIES)
  .refine((ids) => new Set(ids).size === ids.length, 'each modality at most once');

export const createGroupBodySchema = z.object({
  name: nameSchema,
  color: colorSchema.optional(),
  /** Hints only: they never restrict who can join (M5 spec §3). */
  recommendedLevelId: z.uuid().nullable().optional(),
  recommendedCategoryId: z.uuid().nullable().optional(),
  modalityIds: modalityIdsSchema.optional(),
});

/** The same fields as create, each optional; `null` clears a hint, a list replaces the modalities. */
export const updateGroupBodySchema = createGroupBodySchema.partial();

export const putGroupCoachesBodySchema = z.object({
  coaches: z
    .array(
      z.object({
        coachId: z.uuid(),
        /**
         * Optional and with no effect on rights: lead and assistant no longer differ (DEV-181).
         * Missing keeps a listed coach's stored role; a new coach is stored as assistant.
         */
        role: groupCoachRoleSchema.optional(),
      }),
    )
    .max(MAX_COACHES)
    .refine(
      (list) => new Set(list.map((entry) => entry.coachId)).size === list.length,
      'each coach at most once',
    ),
});

// Roster

export const membersQuerySchema = z
  .object({
    /** The day to answer for; today in Rio Verde when missing. */
    date: z.iso.date().optional(),
    /** Every stay, including closed ones. Not together with `date`. */
    history: z.enum(['true', 'false']).default('false'),
  })
  .refine((query) => query.date === undefined || query.history === 'false', {
    message: 'date and history cannot be used together',
  });

/** One stay of an athlete in a group. No CPF, contact, birth date or health field. */
export const memberSchema = z
  .object({
    athleteId: z.uuid(),
    fullName: z.string(),
    /** Computed from the birth year, never stored; null when no active category fits. */
    category: refSchema.nullable(),
    technicalLevel: refSchema.nullable(),
    status: z.enum(ATHLETE_STATUSES),
    joinedAt: z.iso.date(),
    leftAt: z.iso.date().nullable(),
  })
  .meta({ id: 'GroupMember' });

export const memberListSchema = z
  .object({ members: z.array(memberSchema) })
  .meta({ id: 'GroupMemberList' });

export const addMembersBodySchema = z.object({
  athleteIds: z
    .array(z.uuid())
    .min(1)
    .max(MAX_MEMBERS_PER_REQUEST)
    .refine((ids) => new Set(ids).size === ids.length, 'each athlete at most once'),
  /** Today in Rio Verde when missing. May be backdated, never in the future (M5-D16). */
  joinedAt: z.iso.date().optional(),
});

export const ADD_MEMBER_RESULTS = [
  'added',
  'already_member',
  'athlete_inactive',
  'athlete_not_found',
  'overlaps_history',
] as const;

export const addMembersResultSchema = z
  .object({
    results: z.array(z.object({ athleteId: z.uuid(), result: z.enum(ADD_MEMBER_RESULTS) })),
  })
  .meta({ id: 'AddGroupMembersResult' });

export const leaveBodySchema = z.object({
  /**
   * Today in Rio Verde when missing. Never before the day the athlete joined, never after today
   * (400 `left_in_future`, DEV-181); the same day as joining deletes the stay, as an undo of a
   * wrong add (M5-D16).
   */
  leftAt: z.iso.date().optional(),
});

export const leaveResultSchema = z
  .object({ athleteId: z.uuid(), joinedAt: z.iso.date(), leftAt: z.iso.date() })
  .meta({ id: 'GroupMemberLeft' });

// Suggestions

export const suggestionSchema = z
  .object({
    athleteId: z.uuid(),
    fullName: z.string(),
    category: refSchema.nullable(),
    technicalLevel: refSchema.nullable(),
  })
  .meta({ id: 'GroupSuggestion' });

export const suggestionListSchema = z
  .object({ athletes: z.array(suggestionSchema) })
  .meta({ id: 'GroupSuggestionList' });

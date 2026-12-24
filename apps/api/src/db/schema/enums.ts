import { pgEnum } from 'drizzle-orm/pg-core';

/** Stored roles only. `athlete` and `guardian` are derived from related rows, never stored. */
export const roleEnum = pgEnum('role', ['admin', 'management', 'coach']);
export const userStatusEnum = pgEnum('user_status', ['invited', 'active', 'inactive']);
export const tokenTypeEnum = pgEnum('token_type', ['invite', 'password_reset']);
export const sexEnum = pgEnum('sex', ['female', 'male']);
export const emailStatusEnum = pgEnum('email_status', ['queued', 'sent', 'failed', 'suppressed']);
export const athleteStatusEnum = pgEnum('athlete_status', ['active', 'on_leave', 'inactive']);
export const guardianRelationshipEnum = pgEnum('guardian_relationship', [
  'mother',
  'father',
  'grandparent',
  'uncle_aunt',
  'sibling',
  'legal_guardian',
  'other',
]);
export const enrollmentStatusEnum = pgEnum('enrollment_status', [
  'pending',
  'in_review',
  'approved',
  'rejected',
]);
export const documentRequirementEnum = pgEnum('document_requirement', [
  'enrollment',
  'competition',
  'optional',
]);
export const documentStatusEnum = pgEnum('document_status', [
  'pending',
  'approved',
  'resubmit_requested',
]);
export const measurementEnum = pgEnum('measurement', ['time', 'distance', 'height', 'points']);
export const betterDirectionEnum = pgEnum('better_direction', ['lower', 'higher']);
export const disciplineKindEnum = pgEnum('discipline_kind', ['individual', 'relay', 'combined']);
/**
 * A consistency label only. Download permission never comes from `kind`: it comes from the link
 * tables (`enrollment_files`, `athlete_documents`, `people.photo_file_id`,
 * `attendance_justifications.file_id`, `events.authorization_template_file_id`,
 * `travel_authorizations.file_id`, `foundation_settings.travel_authorization_template_file_id`,
 * `post_images.file_id`).
 * `athlete_photo` is the photo of any person (`people.photo_file_id`), athlete or not: the name is
 * from when only athletes had one, and one person has one photo whichever screen sent it (DEV-356).
 */
export const fileKindEnum = pgEnum('file_kind', [
  'enrollment_document',
  'athlete_document',
  'athlete_photo',
  'site_image',
  'training_pdf',
  'attendance_justification',
  'event_authorization_template',
  'travel_authorization',
  'post_image',
]);
export const trainingModeEnum = pgEnum('training_mode', ['prescribed', 'pdf']);
export const blockKindEnum = pgEnum('block_kind', ['warmup', 'drills', 'main', 'cooldown']);
export const moodEnum = pgEnum('mood', ['exhausted', 'ok', 'good', 'great']);
export const attendanceStatusEnum = pgEnum('attendance_status', ['present', 'absent', 'excused']);
export const justificationStatusEnum = pgEnum('justification_status', [
  'pending',
  'accepted',
  'refused',
  'cancelled',
]);
export const eventTypeEnum = pgEnum('event_type', [
  'external_competition',
  'foundation_event',
  'meeting',
  'uniform_delivery',
  'social',
  'other',
]);
export const eventAccessEnum = pgEnum('event_access', ['open', 'exclusive']);
export const rsvpEnum = pgEnum('rsvp', ['pending', 'yes', 'no']);
export const participationOriginEnum = pgEnum('participation_origin', ['convoked', 'joined']);
/** Mirrors `COMPETITION_LEVELS` in `@escolinha/shared`. */
export const competitionLevelEnum = pgEnum('competition_level', [
  'municipal',
  'regional',
  'state',
  'national',
  'international',
  'school',
]);
/** The marks enums mirror the constants in `@escolinha/shared` (`marks/labels.ts`). */
export const resultPhaseEnum = pgEnum('result_phase', [
  'heat',
  'qualification',
  'semifinal',
  'semifinal_by_time',
  'final',
  'final_by_time',
  'single',
]);
export const resultStatusEnum = pgEnum('result_status', ['ok', 'dns', 'dnf', 'dq', 'nm']);
export const qualificationKindEnum = pgEnum('qualification_kind', [
  'by_place',
  'by_time',
  'by_referee',
  'by_jury',
  'by_draw',
]);
export const timingMethodEnum = pgEnum('timing_method', ['electronic', 'manual']);
export const markContextEnum = pgEnum('mark_context', ['training', 'competition']);
export const markAuthorEnum = pgEnum('mark_author', ['staff', 'family']);
export const trainingMarkReviewActionEnum = pgEnum('training_mark_review_action', [
  'exclude',
  'correct',
]);
/** The feed enums mirror the constants in `@escolinha/shared` (`feed/labels.ts`). */
export const postTypeEnum = pgEnum('post_type', ['notice', 'news', 'achievement', 'poll']);
export const postTargetKindEnum = pgEnum('post_target_kind', [
  'everyone',
  'role',
  'group',
  'athlete',
]);
export const postTargetRoleEnum = pgEnum('post_target_role', ['coach', 'athlete', 'guardian']);
/** The inventory enums mirror the constants in `@escolinha/shared` (`inventory/labels.ts`). */
export const stockMovementKindEnum = pgEnum('stock_movement_kind', [
  'in',
  'out',
  'return',
  'adjustment',
]);
export const stockMovementReasonEnum = pgEnum('stock_movement_reason', [
  'purchase',
  'donation',
  'initial_count',
  'used',
  'damaged',
  'lost',
  'delivery',
  'loan_return',
  'correction',
  'other',
]);
/** Public site partner groups, in display order (M9-D3). */
export const sitePartnerKindEnum = pgEnum('site_partner_kind', [
  'realization',
  'sponsor',
  'partner',
  'supervision',
  'timing',
  'insurance',
]);

export { isCoach, isStaff, type AthleteRef } from './athlete-access.js';
export {
  justificationSubmitOutcome,
  type AttendanceJustificationRef,
  type AttendanceReportRef,
  type AttendanceSessionRef,
  type AttendanceSourceRef,
  type EventDayRef,
  type EventSessionRef,
  type JustificationSubmitOutcome,
  type TrainingSessionRef,
} from './attendance-access.js';
export type { ChatMessageRef, ChatPostRef } from './chat-access.js';
export type {
  AssignmentRef,
  AssignmentTargetRef,
  CommentRef,
  FeedbackRef,
  FeedbackTargetRef,
  GroupCoachRef,
  GroupRef,
  ThreadRef,
  TrainingReadRef,
  TrainingRef,
} from './coach-access.js';
export { can, type Action, type Can } from './can.js';
export {
  rsvpAnswersAs,
  type EventAthleteRef,
  type EventRef,
  type ParticipationRef,
  type PersonalMarkRef,
  type ResultRef,
} from './event-access.js';
export {
  toFeedActor,
  type ActorFeedScope,
  type PollRef,
  type PollResultsRef,
  type PostCommentCreateRef,
  type PostCommentRef,
  type PostCreateRef,
  type PostRef,
  type PostUpdateRef,
} from './feed-access.js';
export { derivedRolesOf } from './derived.js';
export { definePolicy, type Policy, type Rule } from './define-policy.js';
export {
  DERIVED_ROLES,
  STORED_ROLES,
  type Actor,
  type DerivedRole,
  type StoredRole,
} from './types.js';

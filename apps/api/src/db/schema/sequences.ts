import { pgSequence } from 'drizzle-orm/pg-core';

/** Registration numbers, displayed as #001. Never reused. */
export const athleteRegistrationSeq = pgSequence('athlete_registration_seq');
/** The number part of the enrollment protocol INS-<year>-<NNNN>; keeps growing across years. */
export const enrollmentProtocolSeq = pgSequence('enrollment_protocol_seq');

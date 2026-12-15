import { z } from 'zod';

/** What both badges say about the window and where the news starts (DEV-178, M10 D2). */
const newsFields = {
  /** First day of the window, `YYYY-MM-DD`: 14 days before today in Rio Verde. */
  from: z.iso.date(),
  /** Last day of the window, `YYYY-MM-DD`: 7 days after today in Rio Verde. */
  to: z.iso.date(),
  /** Unread comments in the window: the unread comments of the week views, summed. */
  unreadComments: z.number().int(),
  /** The badge number. */
  total: z.number().int(),
  /** Date of the earliest assignment in the window that holds news, or null when none does. */
  firstNewsDate: z.iso.date().nullable(),
  /** The ISO week (`YYYY-Www`) of `firstNewsDate`, for the week screen to open on. */
  firstNewsWeek: z.string().nullable(),
};

/** The badge of one athlete's trainings (the "Treinos" tab of "Minha área"). */
export const athleteNewsSchema = z
  .object({
    athleteId: z.uuid(),
    ...newsFields,
    /** Assignments in the window the caller has not opened yet (M5-D22). */
    unopened: z.number().int(),
  })
  .meta({ id: 'AthleteNews' });

/** The badge of "Minha semana": unread comments under the assignments the caller manages. */
export const assignmentNewsSchema = z.object(newsFields).meta({ id: 'AssignmentNews' });

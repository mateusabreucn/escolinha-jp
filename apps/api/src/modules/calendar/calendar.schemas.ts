import { z } from 'zod';

export const ownCalendarFeedSchema = z.object({
  active: z.boolean(),
  createdAt: z.iso.datetime().nullable(),
});

export const createdCalendarFeedSchema = z.object({
  url: z.url().describe('The secret link. Returned only here: the server keeps its hash'),
});

/**
 * Never a 400: a missing, repeated or oversized token reads as an empty one, which is simply
 * unknown (404), so every bad link gets one answer.
 */
export const feedQuerySchema = z.object({ token: z.string().max(100).catch('') });

export const feedBodySchema = z.string().describe('An iCalendar file (RFC 5545) of open events');

export const noContentSchema = z.undefined().describe('No content');

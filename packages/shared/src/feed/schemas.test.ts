import { describe, expect, it } from 'vitest';
import {
  createPostCreateSchema,
  createPostUpdateSchema,
  pollVoteBodySchema,
  postCommentBodySchema,
  postProblem,
} from './schemas.js';

const NOW = new Date('2026-12-10T12:00:00Z');
const FUTURE = '2026-12-15T12:00:00-03:00';
const PAST = '2026-12-09T12:00:00-03:00';
const GROUP_ID = '11111111-1111-4111-8111-111111111111';
const ATHLETE_ID = '22222222-2222-4222-8222-222222222222';
const OPTION_1 = '33333333-3333-4333-8333-333333333333';
const OPTION_2 = '44444444-4444-4444-8444-444444444444';

const postCreateSchema = createPostCreateSchema(() => NOW);
const postUpdateSchema = createPostUpdateSchema(() => NOW);

const minimalNotice = {
  type: 'notice' as const,
  title: 'Treino de sábado',
  body: 'Levar água e tênis.',
  targets: [{ kind: 'everyone' as const }],
};

const minimalPoll = {
  type: 'poll' as const,
  title: 'Melhor horário para o treino?',
  targets: [{ kind: 'group' as const, groupId: GROUP_ID }],
  pollOptions: ['Manhã', 'Tarde'],
  pollMultiple: false,
};

describe('postCreateSchema (M8-D1, D2, D7, D11)', () => {
  it('accepts a valid notice with defaults', () => {
    expect(postCreateSchema.parse(minimalNotice)).toEqual({
      ...minimalNotice,
      important: false,
      pinned: false,
      isPublic: false,
      commentsOpen: true,
    });
  });

  it('accepts a valid public notice aimed at everyone, with no image-authorization field', () => {
    const parsed = postCreateSchema.parse({
      ...minimalNotice,
      type: 'achievement',
      isPublic: true,
    });
    expect(parsed.isPublic).toBe(true);
    expect('imageAuthorization' in parsed).toBe(false);
    expect('imageConsentConfirmed' in parsed).toBe(false);
  });

  it('accepts a poll with no body and a future closing date', () => {
    const parsed = postCreateSchema.parse({
      ...minimalPoll,
      pollClosesAt: FUTURE,
    });
    expect(parsed.body).toBeUndefined();
    expect(parsed.pollClosesAt).toBe(FUTURE);
  });

  it('rejects a non-poll without a body', () => {
    const result = postCreateSchema.safeParse({
      type: 'notice',
      title: 'Aviso sem texto',
      targets: [{ kind: 'everyone' }],
    });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.path).toEqual(['body']);
  });

  it('rejects title and body outside limits', () => {
    expect(postCreateSchema.safeParse({ ...minimalNotice, title: '' }).success).toBe(false);
    expect(postCreateSchema.safeParse({ ...minimalNotice, title: 'x'.repeat(121) }).success).toBe(
      false,
    );
    expect(postCreateSchema.safeParse({ ...minimalNotice, body: 'x'.repeat(5001) }).success).toBe(
      false,
    );
  });

  it('refuses everyone combined with another target (M8-D2)', () => {
    const result = postCreateSchema.safeParse({
      ...minimalNotice,
      targets: [{ kind: 'everyone' }, { kind: 'role', role: 'athlete' }],
    });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.path).toEqual(['targets']);
  });

  it('refuses duplicate targets and empty targets', () => {
    expect(postCreateSchema.safeParse({ ...minimalNotice, targets: [] }).success).toBe(false);
    expect(
      postCreateSchema.safeParse({
        ...minimalNotice,
        targets: [
          { kind: 'group', groupId: GROUP_ID },
          { kind: 'group', groupId: GROUP_ID },
        ],
      }).success,
    ).toBe(false);
  });

  it('refuses a public poll (M8-D7)', () => {
    const result = postCreateSchema.safeParse({
      ...minimalPoll,
      targets: [{ kind: 'everyone' }],
      isPublic: true,
    });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.path).toEqual(['isPublic']);
  });

  it('refuses a public post not aimed solely at everyone (M8-D7)', () => {
    const result = postCreateSchema.safeParse({
      ...minimalNotice,
      targets: [{ kind: 'athlete', athleteId: ATHLETE_ID }],
      isPublic: true,
    });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.path).toEqual(['isPublic']);
  });

  it('refuses a poll with 1 or 11 options (M8-D11)', () => {
    expect(postCreateSchema.safeParse({ ...minimalPoll, pollOptions: ['Só uma'] }).success).toBe(
      false,
    );
    expect(
      postCreateSchema.safeParse({
        ...minimalPoll,
        pollOptions: Array.from({ length: 11 }, (_, i) => `Opção ${i + 1}`),
      }).success,
    ).toBe(false);
    expect(
      postCreateSchema.safeParse({
        ...minimalPoll,
        pollOptions: Array.from({ length: 10 }, (_, i) => `Opção ${i + 1}`),
      }).success,
    ).toBe(true);
  });

  it('refuses a poll closing date in the past or at now (M8-D11)', () => {
    const past = postCreateSchema.safeParse({ ...minimalPoll, pollClosesAt: PAST });
    expect(past.success).toBe(false);
    expect(past.error?.issues[0]?.path).toEqual(['pollClosesAt']);

    const equal = postCreateSchema.safeParse({
      ...minimalPoll,
      pollClosesAt: NOW.toISOString(),
    });
    expect(equal.success).toBe(false);
  });

  it('refuses poll fields on a non-poll post', () => {
    expect(postCreateSchema.safeParse({ ...minimalNotice, pollOptions: ['A', 'B'] }).success).toBe(
      false,
    );
    expect(postCreateSchema.safeParse({ ...minimalNotice, pollMultiple: true }).success).toBe(
      false,
    );
    expect(postCreateSchema.safeParse({ ...minimalNotice, pollClosesAt: FUTURE }).success).toBe(
      false,
    );
  });
});

describe('postUpdateSchema (M8-D4)', () => {
  it('keeps only changed fields and requires at least one field', () => {
    expect(postUpdateSchema.parse({ title: 'Novo título' })).toEqual({ title: 'Novo título' });
    expect(postUpdateSchema.safeParse({}).success).toBe(false);
  });

  it('refuses everyone combined with another target and closing date in the past', () => {
    expect(
      postUpdateSchema.safeParse({
        targets: [{ kind: 'everyone' }, { kind: 'group', groupId: GROUP_ID }],
      }).success,
    ).toBe(false);
    expect(postUpdateSchema.safeParse({ pollClosesAt: PAST }).success).toBe(false);
    expect(postUpdateSchema.safeParse({ pollClosesAt: FUTURE }).success).toBe(true);
    expect(postUpdateSchema.safeParse({ pollClosesAt: null }).success).toBe(true);
  });

  it('refuses public with a non-everyone target when both are provided', () => {
    expect(
      postUpdateSchema.safeParse({
        isPublic: true,
        targets: [{ kind: 'role', role: 'coach' }],
      }).success,
    ).toBe(false);
  });
});

describe('postProblem (M8-D7, D11)', () => {
  it('returns null for a valid public notice', () => {
    expect(
      postProblem(
        {
          type: 'notice',
          targets: [{ kind: 'everyone' }],
          isPublic: true,
        },
        NOW,
      ),
    ).toBeNull();
  });

  it.each([
    [
      { type: 'poll' as const, targets: [{ kind: 'everyone' as const }], isPublic: true },
      'public_poll_not_allowed',
    ],
    [
      {
        type: 'news' as const,
        targets: [{ kind: 'group' as const, groupId: GROUP_ID }],
        isPublic: true,
      },
      'public_requires_everyone',
    ],
    [
      {
        type: 'poll' as const,
        targets: [{ kind: 'everyone' as const }],
        isPublic: false,
        pollOptions: ['A'],
      },
      'invalid_poll_options',
    ],
    [
      {
        type: 'poll' as const,
        targets: [{ kind: 'everyone' as const }],
        isPublic: false,
        pollOptions: ['A', 'B'],
        pollClosesAt: PAST,
      },
      'poll_closes_in_past',
    ],
  ])('returns the expected error code for %j -> %s', (input, code) => {
    expect(postProblem(input, NOW)).toBe(code);
  });
});

describe('postCommentBodySchema (M8-D10)', () => {
  it('accepts 1 to 2000 trimmed characters and rejects empty or > 2000', () => {
    expect(postCommentBodySchema.parse({ body: '  Ótima notícia!  ' })).toEqual({
      body: 'Ótima notícia!',
    });
    expect(postCommentBodySchema.safeParse({ body: '   ' }).success).toBe(false);
    expect(postCommentBodySchema.safeParse({ body: 'x'.repeat(2001) }).success).toBe(false);
  });
});

describe('pollVoteBodySchema (M8-D11)', () => {
  it('accepts 1 to 10 distinct option UUIDs and rejects empty, duplicates or > 10', () => {
    expect(pollVoteBodySchema.parse({ optionIds: [OPTION_1, OPTION_2] })).toEqual({
      optionIds: [OPTION_1, OPTION_2],
    });
    expect(pollVoteBodySchema.safeParse({ optionIds: [] }).success).toBe(false);
    expect(pollVoteBodySchema.safeParse({ optionIds: [OPTION_1, OPTION_1] }).success).toBe(false);
    expect(pollVoteBodySchema.safeParse({ optionIds: ['not-a-uuid'] }).success).toBe(false);
  });
});

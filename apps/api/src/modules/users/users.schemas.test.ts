import { describe, expect, it } from 'vitest';
import { inviteUserBodySchema, updateUserBodySchema } from './users.schemas.js';

describe('user body schemas and NUL characters', () => {
  it('refuses a null character in the full name when inviting', () => {
    const result = inviteUserBodySchema.safeParse({
      fullName: 'No\u0000me',
      email: 'a@example.org',
      roles: [],
    });

    expect(result.success).toBe(false);
  });

  it('refuses a null character in the full name when editing', () => {
    expect(updateUserBodySchema.safeParse({ fullName: 'No\u0000me' }).success).toBe(false);
  });

  it('still accepts a normal full name, trimmed', () => {
    expect(updateUserBodySchema.safeParse({ fullName: ' Maria da Silva ' })).toMatchObject({
      success: true,
      data: { fullName: 'Maria da Silva' },
    });
  });
});

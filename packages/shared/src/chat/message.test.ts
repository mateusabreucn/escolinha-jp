import { describe, expect, it } from 'vitest';
import { CHAT_MESSAGE_MAX_LENGTH, chatMessageBodySchema } from './message.js';

const CLIENT_ID = '3f0e8a52-7a36-4c9f-9b56-0c1f6f6f2f10';
const parse = (body: unknown, clientId: unknown = CLIENT_ID) =>
  chatMessageBodySchema.safeParse({ clientId, body });

describe('chatMessageBodySchema', () => {
  it('trims the text', () => {
    expect(parse('  Oi, tudo bem?\n').data).toEqual({ clientId: CLIENT_ID, body: 'Oi, tudo bem?' });
  });

  it('accepts 2000 characters after trimming and refuses 2001', () => {
    expect(CHAT_MESSAGE_MAX_LENGTH).toBe(2000);
    expect(parse(` ${'a'.repeat(2000)} `).success).toBe(true);
    expect(parse('a'.repeat(2001)).success).toBe(false);
  });

  it('refuses an empty, blank or null-character text', () => {
    for (const body of ['', '   \n', 'a\u0000b', null, undefined]) {
      expect(parse(body).success).toBe(false);
    }
  });

  it('requires a uuid as the client id', () => {
    for (const clientId of ['', 'abc', null, 1]) expect(parse('Oi', clientId).success).toBe(false);
    expect(chatMessageBodySchema.safeParse({ body: 'Oi' }).success).toBe(false);
  });
});

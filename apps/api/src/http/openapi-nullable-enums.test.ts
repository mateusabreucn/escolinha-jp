import { describe, expect, it } from 'vitest';
import { listNullInNullableEnums } from './openapi-nullable-enums.js';

describe('listNullInNullableEnums', () => {
  it('adds null to a nullable enum, at any depth', () => {
    const document = { a: [{ anyOf: [{ type: 'string', nullable: true, enum: ['x', 'y'] }] }] };

    expect(listNullInNullableEnums(document)).toEqual({
      a: [{ anyOf: [{ type: 'string', nullable: true, enum: ['x', 'y', null] }] }],
    });
  });

  it('leaves every other schema as it is, and a null already listed once', () => {
    const document = {
      required: { type: 'string', enum: ['x'] },
      listed: { type: 'string', nullable: true, enum: ['x', null] },
      text: { type: 'string', nullable: true },
      empty: null,
    };

    expect(listNullInNullableEnums(document)).toEqual(document);
  });

  it('does not change the document it is given', () => {
    const document = { schema: { type: 'string', nullable: true, enum: ['x'] } };

    listNullInNullableEnums(document);

    expect(document.schema.enum).toEqual(['x']);
  });
});

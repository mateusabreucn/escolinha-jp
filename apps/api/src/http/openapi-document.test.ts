import { readFile } from 'node:fs/promises';
import { beforeAll, describe, expect, it } from 'vitest';
import { testConfig } from '../../test/helpers/test-config.js';
import { buildApp } from '../app.js';
import { createDb } from '../db/client.js';

interface NullableEnum {
  /** Where the schema sits in the document, as a JSON pointer without escaping. */
  pointer: string;
  listsNull: boolean;
}

/** Every `nullable: true` schema with an `enum`, at any depth of the document. */
function findNullableEnums(node: unknown, pointer = '#'): NullableEnum[] {
  if (node === null || typeof node !== 'object') return [];
  const nested = Object.entries(node).flatMap(([key, child]) =>
    findNullableEnums(child, `${pointer}/${key}`),
  );
  if (!('nullable' in node) || node.nullable !== true) return nested;
  if (!('enum' in node) || !Array.isArray(node.enum)) return nested;
  return [{ pointer, listsNull: node.enum.includes(null) }, ...nested];
}

const withoutNull = (found: NullableEnum[]) =>
  found.filter((schema) => !schema.listsNull).map((schema) => schema.pointer);

/** The document as the app builds it now, from the route schemas. No connection is opened. */
async function builtDocument(): Promise<unknown> {
  const connection = createDb('postgres://openapi:openapi@127.0.0.1:1/openapi');
  const app = await buildApp({
    config: testConfig('postgres://openapi:openapi@127.0.0.1:1/openapi'),
    db: connection.db,
    email: { worker: false },
  });
  await app.ready();
  const document: unknown = app.swagger();
  await app.close();
  await connection.close();
  return document;
}

/** The exported document the client is generated from (`pnpm api:spec`). */
async function exportedDocument(): Promise<unknown> {
  const file = new URL('../../../../packages/api-client/openapi.json', import.meta.url);
  return JSON.parse(await readFile(file, 'utf8')) as unknown;
}

describe('findNullableEnums', () => {
  it('finds nullable enums in parameters, bodies, responses and components, however nested', () => {
    const bad = { type: 'string', nullable: true, enum: ['a'] };
    const found = findNullableEnums({
      paths: {
        '/x': {
          get: {
            parameters: [{ name: 'q', in: 'query', schema: bad }],
            requestBody: {
              content: { 'application/json': { schema: { anyOf: [{ type: 'string' }, bad] } } },
            },
            responses: {
              200: { content: { 'application/json': { schema: { type: 'array', items: bad } } } },
            },
          },
        },
      },
      components: {
        schemas: {
          A: { oneOf: [{ type: 'object', properties: { nullable: bad, enum: bad } }] },
          B: { allOf: [{ type: 'object', additionalProperties: bad }] },
          C: { type: 'string', nullable: true, enum: ['a', null] },
          D: { type: 'string', enum: ['a'] },
        },
      },
    });

    expect(withoutNull(found)).toEqual([
      '#/paths//x/get/parameters/0/schema',
      '#/paths//x/get/requestBody/content/application/json/schema/anyOf/1',
      '#/paths//x/get/responses/200/content/application/json/schema/items',
      '#/components/schemas/A/oneOf/0/properties/nullable',
      '#/components/schemas/A/oneOf/0/properties/enum',
      '#/components/schemas/B/allOf/0/additionalProperties',
    ]);
    expect(found).toHaveLength(7);
  });
});

describe.each([
  ['built from the route schemas', builtDocument],
  ['exported to packages/api-client', exportedDocument],
])('OpenAPI document %s', (_source, load) => {
  let found: NullableEnum[];

  beforeAll(async () => {
    found = findNullableEnums(await load());
  });

  it('has nullable enums in request bodies and in responses to check', () => {
    const pointers = found.map((schema) => schema.pointer);
    expect(pointers).toContain(
      '#/paths//api/attendance/sessions/{id}/records/put/requestBody/content/application/json/schema/properties/records/items/properties/status',
    );
    expect(pointers).toContain('#/components/schemas/AttendanceRecord/properties/status');
  });

  it('lists null among the values of every nullable enum', () => {
    expect(withoutNull(found)).toEqual([]);
  });
});

/**
 * A copy of the OpenAPI document where every `nullable: true` schema with an `enum` also lists
 * `null` among the values. OpenAPI 3.0 allows `null` there only when the enum has it; Zod's
 * `openapi-3.0` target leaves it out, and the generated client then drops the `| null`. Applied to
 * the whole document, so a new schema needs nothing of its own.
 */
export function listNullInNullableEnums<T>(document: T): T {
  return visit(document) as T;
}

function visit(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(visit);
  if (node === null || typeof node !== 'object') return node;
  const copy: Record<string, unknown> = Object.fromEntries(
    Object.entries(node).map(([key, child]) => [key, visit(child)]),
  );
  const values = copy.enum;
  if (copy.nullable === true && Array.isArray(values) && !values.includes(null)) {
    copy.enum = [...(values as unknown[]), null];
  }
  return copy;
}

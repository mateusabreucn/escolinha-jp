import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { enrollmentFormSchema } from '../enrollment/form.js';
import { auditValueLabel, hasAuditFieldLabel } from './field-labels.js';
import { AUDIT_ACTIONS, AUDIT_ENTITIES } from './labels.js';

/**
 * Completeness of the audit labels, derived from the real `recordAudit` calls of `apps/api`:
 * a new call with an action, an entity or a field that has no pt-BR label fails here.
 */
const API_SRC = fileURLToPath(new URL('../../../../apps/api/src', import.meta.url));

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return name.endsWith('.ts') && !name.includes('.test.') ? [path] : [];
  });
}

const parse = (file: string) =>
  ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true);

// Schema: table variable -> its columns, and the pgEnum values.
const schemaFiles = sourceFiles(join(API_SRC, 'db/schema'));
const tableColumns = new Map<string, string[]>();
for (const file of schemaFiles) {
  const walk = (node: ts.Node): void => {
    if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.initializer &&
      ts.isCallExpression(node.initializer) &&
      node.initializer.expression.getText() === 'pgTable'
    ) {
      const columns = node.initializer.arguments[1];
      if (columns && ts.isObjectLiteralExpression(columns)) {
        tableColumns.set(
          node.name.text,
          columns.properties.flatMap((p) =>
            p.name && ts.isIdentifier(p.name) ? [p.name.text] : [],
          ),
        );
      }
    }
    ts.forEachChild(node, walk);
  };
  walk(parse(file));
}

/** pgEnum name (`'user_status'`) -> its values. */
const enumValues = new Map<string, string[]>();
{
  const walk = (node: ts.Node): void => {
    if (ts.isCallExpression(node) && node.expression.getText() === 'pgEnum') {
      const [name, values] = node.arguments;
      if (name && values && ts.isStringLiteral(name) && ts.isArrayLiteralExpression(values)) {
        enumValues.set(
          name.text,
          values.elements.flatMap((v) => (ts.isStringLiteral(v) ? [v.text] : [])),
        );
      }
    }
    ts.forEachChild(node, walk);
  };
  walk(parse(join(API_SRC, 'db/schema/enums.ts')));
}

/** The part of a Zod 4 schema the form walk reads. */
interface ZodNode {
  def: { type: string; innerType?: ZodNode; in?: ZodNode; element?: ZodNode };
  shape?: Record<string, ZodNode>;
}

/** `section.field` paths of the enrollment form; a guardian is `guardians.0.field`. */
function enrollmentFormPaths(): string[] {
  const unwrap = (schema: ZodNode): ZodNode => {
    const { type, innerType, in: input } = schema.def;
    if (['default', 'optional', 'nullable', 'readonly'].includes(type) && innerType) {
      return unwrap(innerType);
    }
    return type === 'pipe' && input ? unwrap(input) : schema;
  };
  const walk = (schema: ZodNode, path: string): string[] => {
    const inner = unwrap(schema);
    if (inner.def.type === 'object' && inner.shape) {
      return Object.entries(inner.shape).flatMap(([key, child]) =>
        walk(child, path ? `${path}.${key}` : key),
      );
    }
    const element = inner.def.element && unwrap(inner.def.element);
    if (inner.def.type === 'array' && element?.def.type === 'object') {
      return walk(element, `${path}.0`);
    }
    return [path];
  };
  return walk(enrollmentFormSchema, '');
}

const ENROLLMENT_FORM = 'enrollment form';

/**
 * `recordAudit` calls that audit a whole database row (or a subset picked at run time): their
 * fields are the columns of these tables. A new call of this kind must be listed here.
 */
const ROW_AUDITS: Record<string, string[]> = {
  'modules/athletes/athletes.cbat.service.ts': ['athletes'],
  'modules/catalogs/catalogs.service.ts': [
    'categories',
    'technicalLevels',
    'modalities',
    'disciplines',
    'documentTypes',
    'locations',
    'inventoryCategories',
  ],
  'modules/site/site.partners.service.ts': ['sitePartners'],
  'modules/site/site.races.service.ts': ['siteRaces'],
  'modules/site/site.settings.service.ts': ['siteSettings'],
  'modules/enrollments/enrollments.service.ts': ['people', ENROLLMENT_FORM],
  'modules/marks/mark-reviews.service.ts': ['trainingMarkReviews'],
  'modules/settings/settings.service.ts': ['foundationSettings'],
};

interface Scan {
  actions: Set<string>;
  entities: Set<string>;
  /** entity -> field names */
  fields: Map<string, Set<string>>;
  /** What the scan could not follow: each one needs a simpler call or a ROW_AUDITS entry. */
  unresolved: string[];
}

function scan(): Scan {
  const out: Scan = { actions: new Set(), entities: new Set(), fields: new Map(), unresolved: [] };
  const files = sourceFiles(API_SRC)
    .filter((file) => !file.includes('/db/schema/'))
    .map((file) => ({ file, sf: parse(file) }));

  // Variables and functions of the whole API, by name (the same name twice merges both).
  const globalVars = new Map<string, ts.Expression[]>();
  const globalFuncs = new Map<string, ts.FunctionLikeDeclaration[]>();
  const localVars = new Map<string, Map<string, ts.Expression[]>>();
  const localFuncs = new Map<string, Map<string, ts.FunctionLikeDeclaration[]>>();
  const add = <T>(map: Map<string, T[]>, key: string, value: T) =>
    map.set(key, [...(map.get(key) ?? []), value]);
  for (const { file, sf } of files) {
    const fileVars = new Map<string, ts.Expression[]>();
    const fileFuncs = new Map<string, ts.FunctionLikeDeclaration[]>();
    localVars.set(file, fileVars);
    localFuncs.set(file, fileFuncs);
    const walk = (node: ts.Node): void => {
      if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer) {
        add(fileVars, node.name.text, node.initializer);
        add(globalVars, node.name.text, node.initializer);
        if (ts.isArrowFunction(node.initializer) || ts.isFunctionExpression(node.initializer)) {
          add(fileFuncs, node.name.text, node.initializer);
          add(globalFuncs, node.name.text, node.initializer);
        }
      }
      if (ts.isFunctionDeclaration(node) && node.name) {
        add(fileFuncs, node.name.text, node);
        add(globalFuncs, node.name.text, node);
      }
      ts.forEachChild(node, walk);
    };
    walk(sf);
  }

  const importedBy = new Map<string, Set<string>>();
  for (const { file, sf } of files) {
    const names = new Set<string>();
    for (const statement of sf.statements) {
      const bindings = ts.isImportDeclaration(statement)
        ? statement.importClause?.namedBindings
        : undefined;
      if (bindings && ts.isNamedImports(bindings)) {
        bindings.elements.forEach((el) => names.add((el.propertyName ?? el.name).text));
      }
    }
    importedBy.set(file, names);
  }
  /** A name is looked up in the file of the node that uses it, then among that file's imports. */
  const lookup = <T>(
    local: Map<string, Map<string, T[]>>,
    global: Map<string, T[]>,
    name: string,
    from: ts.Node,
  ): T[] | undefined => {
    const file = from.getSourceFile().fileName;
    return (
      local.get(file)?.get(name) ?? (importedBy.get(file)?.has(name) ? global.get(name) : undefined)
    );
  };

  for (const { file, sf } of files) {
    const rel = relative(API_SRC, file);
    if (!sf.text.includes('recordAudit(')) continue;
    // Nodes already followed for the current input, so a recursive helper ends.
    let seen = new Set<ts.Node>();
    const where = (n: ts.Node) =>
      `${rel}:${sf.getLineAndCharacterOfPosition(n.getStart()).line + 1}`;

    const strings = (e: ts.Expression, into: Set<string>, call: ts.Node, depth = 0): void => {
      if (ts.isStringLiteral(e) || ts.isNoSubstitutionTemplateLiteral(e)) into.add(e.text);
      else if (ts.isConditionalExpression(e)) {
        strings(e.whenTrue, into, call, depth);
        strings(e.whenFalse, into, call, depth);
      } else if (ts.isParenthesizedExpression(e) || ts.isAsExpression(e)) {
        strings(e.expression, into, call, depth);
      } else if (ts.isIdentifier(e) && depth < 4 && lookup(localVars, globalVars, e.text, e)) {
        lookup(localVars, globalVars, e.text, e)!.forEach((i) => strings(i, into, call, depth + 1));
      } else out.unresolved.push(`${where(call)} string ${e.getText()}`);
    };

    // `catalog.${action}` inside `const audit = (actor, action, ...) => ({...})`: the strings the
    // calls of `audit` pass for `action`.
    const template = (e: ts.TemplateExpression, into: Set<string>, call: ts.Node): void => {
      const holder = ts.findAncestor(e, ts.isVariableDeclaration);
      const fn = holder?.initializer;
      const span = e.templateSpans[0];
      if (!holder || !fn || !ts.isArrowFunction(fn) || e.templateSpans.length !== 1 || !span) {
        out.unresolved.push(`${where(call)} template ${e.getText()}`);
        return;
      }
      const index = fn.parameters.findIndex((p) => p.name.getText() === span.expression.getText());
      const found = new Set<string>();
      const walk = (n: ts.Node): void => {
        if (
          ts.isCallExpression(n) &&
          n.expression.getText() === holder.name.getText() &&
          n.arguments[index]
        ) {
          strings(n.arguments[index], found, n);
        }
        ts.forEachChild(n, walk);
      };
      walk(sf);
      found.forEach((tail) => into.add(`${e.head.text}${tail}${span.literal.text}`));
    };

    const keys = (e: ts.Expression, into: Set<string>, call: ts.Node, depth = 0): void => {
      if (seen.has(e)) return;
      seen.add(e);
      if (depth > 8) {
        out.unresolved.push(`${where(call)} deep ${e.getText()}`);
      } else if (ts.isObjectLiteralExpression(e)) {
        for (const p of e.properties) {
          if (ts.isSpreadAssignment(p)) keys(p.expression, into, call, depth + 1);
          else if (p.name && (ts.isIdentifier(p.name) || ts.isStringLiteral(p.name))) {
            into.add(p.name.text);
          } else out.unresolved.push(`${where(call)} computed key ${p.getText()}`);
        }
      } else if (ts.isArrayLiteralExpression(e)) {
        e.elements.forEach((el) =>
          keys(ts.isSpreadElement(el) ? el.expression : el, into, call, depth + 1),
        );
      } else if (ts.isStringLiteral(e)) {
        into.add(e.text);
      } else if (
        ts.isParenthesizedExpression(e) ||
        ts.isAsExpression(e) ||
        ts.isAwaitExpression(e) ||
        ts.isNonNullExpression(e)
      ) {
        keys(e.expression, into, call, depth);
      } else if (ts.isConditionalExpression(e)) {
        keys(e.whenTrue, into, call, depth);
        keys(e.whenFalse, into, call, depth);
      } else if (ts.isBinaryExpression(e)) {
        keys(e.left, into, call, depth);
        keys(e.right, into, call, depth);
      } else if (ts.isIdentifier(e) && e.text === 'undefined') {
        return;
      } else if (
        ts.isPropertyAccessExpression(e) &&
        ts.isIdentifier(e.expression) &&
        ['before', 'after'].includes(e.name.text) &&
        lookup(localVars, globalVars, e.expression.text, e)
      ) {
        // `const change = changedFields(row, body, FIELDS)`: the audited keys are in `FIELDS`.
        for (const init of lookup(localVars, globalVars, e.expression.text, e)!) {
          if (!ts.isCallExpression(init)) continue;
          init.arguments.slice(2).forEach((arg) => keys(arg, into, call, depth + 1));
        }
      } else if (ts.isIdentifier(e) && lookup(localVars, globalVars, e.text, e)) {
        lookup(localVars, globalVars, e.text, e)!.forEach((i) => keys(i, into, call, depth + 1));
      } else if (
        ts.isCallExpression(e) &&
        ts.isIdentifier(e.expression) &&
        lookup(localFuncs, globalFuncs, e.expression.text, e)
      ) {
        for (const fn of lookup(localFuncs, globalFuncs, e.expression.text, e)!) {
          const body = fn.body;
          if (body && !ts.isBlock(body)) keys(body, into, call, depth + 1);
          else if (body) {
            const walk = (n: ts.Node): void => {
              if (ts.isReturnStatement(n) && n.expression)
                keys(n.expression, into, call, depth + 1);
              else if (!ts.isFunctionLike(n)) ts.forEachChild(n, walk);
            };
            ts.forEachChild(body, walk);
          }
        }
      } else out.unresolved.push(`${where(call)} keys ${e.getText().slice(0, 80)}`);
    };

    // The entities of this file: every `entity` property (catalogs set it in their definitions).
    const entitiesOfFile = new Set<string>();
    const collectEntities = (n: ts.Node): void => {
      if (ts.isPropertyAssignment(n) && n.name.getText() === 'entity') {
        const probe: ts.Node = n;
        const before = out.unresolved.length;
        strings(n.initializer, entitiesOfFile, probe);
        // `def.entity` is the catalog definitions' own `entity: '...'`, found by this same walk.
        out.unresolved.length = before;
      }
      ts.forEachChild(n, collectEntities);
    };
    collectEntities(sf);

    const visit = (node: ts.Node): void => {
      const [, input] = ts.isCallExpression(node) ? node.arguments : [];
      if (ts.isCallExpression(node) && node.expression.getText() === 'recordAudit' && input) {
        const props = new Map<string, ts.Expression>();
        let literal: ts.Expression | undefined = input;
        // `recordAudit(tx, audit(...))`: follow the local helper that builds the input.
        if (ts.isCallExpression(input) && ts.isIdentifier(input.expression)) {
          const helper = lookup(localFuncs, globalFuncs, input.expression.text, input)?.[0];
          const body = helper?.body;
          literal = body && !ts.isBlock(body) ? body : undefined;
          while (literal && ts.isParenthesizedExpression(literal)) literal = literal.expression;
        }
        if (!literal || !ts.isObjectLiteralExpression(literal)) {
          out.unresolved.push(`${where(node)} recordAudit input ${input.getText().slice(0, 60)}`);
          return;
        }
        for (const p of literal.properties) {
          if (ts.isPropertyAssignment(p) && ts.isIdentifier(p.name))
            props.set(p.name.text, p.initializer);
          else if (ts.isShorthandPropertyAssignment(p)) props.set(p.name.text, p.name);
        }
        const actions = new Set<string>();
        const entities = new Set<string>();
        const fields = new Set<string>();
        const action = props.get('action');
        if (action && ts.isTemplateExpression(action)) template(action, actions, node);
        else if (action) strings(action, actions, node);
        const entity = props.get('entity');
        if (entity && ts.isPropertyAccessExpression(entity))
          entitiesOfFile.forEach((v) => entities.add(v));
        else if (entity) strings(entity, entities, node);
        for (const k of ['before', 'after', 'keyFields', 'sensitiveFields']) {
          const value = props.get(k);
          seen = new Set();
          const before = out.unresolved.length;
          if (value) keys(value, fields, node);
          // A whole-row snapshot: the audited fields are the columns of the listed tables.
          const tables = ROW_AUDITS[rel];
          if (tables && out.unresolved.length > before) {
            out.unresolved.length = before;
            for (const table of tables) {
              const columns =
                table === ENROLLMENT_FORM ? enrollmentFormPaths() : tableColumns.get(table)!;
              columns.forEach((c) => fields.add(c));
            }
          }
        }
        actions.forEach((a) => out.actions.add(a));
        for (const name of entities) {
          out.entities.add(name);
          const set = out.fields.get(name) ?? new Set<string>();
          fields.forEach((f) => set.add(f));
          out.fields.set(name, set);
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(sf);
  }
  return out;
}

const scanned = scan();

describe('audit label completeness (derived from the recordAudit calls of apps/api)', () => {
  it('follows every recordAudit call', () => {
    expect(scanned.unresolved).toEqual([]);
    expect(scanned.actions.size).toBeGreaterThan(100);
  });

  it('has a pt-BR label for every audited action', () => {
    expect([...scanned.actions].filter((a) => !AUDIT_ACTIONS.includes(a))).toEqual([]);
  });

  it('has a pt-BR label for every audited entity', () => {
    expect([...scanned.entities].filter((e) => !AUDIT_ENTITIES.includes(e))).toEqual([]);
  });

  it('has a pt-BR name for every audited field', () => {
    const all = new Set([...scanned.fields.values()].flatMap((set) => [...set]));
    expect([...all].filter((f) => !hasAuditFieldLabel(f)).sort()).toEqual([]);
  });

  /**
   * The coded fields: audit field (or `entity.field`) -> the pgEnum(s) of `apps/api` holding its
   * values. Which fields are coded is a decision; that every value of the enum has a pt-BR label
   * is checked against the real enum, so a new enum value without a label fails.
   */
  const CODED_FIELDS: Record<string, string[]> = {
    role: ['role', 'group_coach_role'],
    coachRole: ['group_coach_role'],
    'user.status': ['user_status'],
    'athlete.status': ['athlete_status'],
    'enrollments.status': ['enrollment_status'],
    'athlete_document.status': ['document_status'],
    'attendance_session.status': ['attendance_status'],
    'attendance_justification.status': ['justification_status'],
    'competition_result.status': ['result_status'],
    'travel_authorization.status': ['document_status'],
    mode: ['training_mode'],
    type: ['event_type', 'post_type'],
    access: ['event_access'],
    rsvp: ['rsvp'],
    origin: ['participation_origin'],
    sex: ['sex'],
    relationship: ['guardian_relationship'],
    context: ['mark_context'],
    enteredAs: ['mark_author'],
    phase: ['result_phase'],
    timing: ['timing_method'],
    qualification: ['qualification_kind'],
    action: ['training_mark_review_action'],
    level: ['competition_level'],
    mood: ['mood'],
    requirement: ['document_requirement'],
    measurement: ['measurement'],
    better: ['better_direction'],
    kind: ['discipline_kind', 'site_partner_kind'],
  };

  it.each(Object.entries(CODED_FIELDS))(
    'labels every value of the coded field %s',
    (key, enums) => {
      const [entity, field] = key.includes('.') ? key.split('.') : ['', key];
      const missing = enums.flatMap((name) => {
        const values = enumValues.get(name);
        expect(values, `pgEnum ${name} not found`).toBeDefined();
        return values!.filter((v) => auditValueLabel(entity!, field!, v) === undefined);
      });
      expect(missing).toEqual([]);
    },
  );

  it('knows every audited field that is an enum column of the schema', () => {
    // An enum column that is audited must be listed in CODED_FIELDS (by field or entity.field).
    const enumColumns = new Set<string>();
    for (const file of schemaFiles) {
      const walk = (node: ts.Node): void => {
        if (
          ts.isPropertyAssignment(node) &&
          ts.isCallExpression(node.initializer) &&
          /Enum$/.test(node.initializer.expression.getText().split('.')[0] ?? '')
        ) {
          enumColumns.add(node.name.getText());
        }
        ts.forEachChild(node, walk);
      };
      walk(parse(file));
    }
    const audited = new Set([...scanned.fields.values()].flatMap((set) => [...set]));
    const coded = new Set(Object.keys(CODED_FIELDS).map((key) => key.split('.').pop()));
    expect([...audited].filter((f) => enumColumns.has(f) && !coded.has(f)).sort()).toEqual([]);
  });
});

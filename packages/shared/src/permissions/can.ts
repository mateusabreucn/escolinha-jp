import type { Policy, Rule } from './define-policy.js';
import * as registry from './registry.js';
import type { Actor } from './types.js';

type AnyPolicy = Policy<string, Record<string, Rule>>;
type RegisteredPolicy = (typeof registry)[keyof typeof registry];

/** `<module>.<rule>` for every rule of the given policies. */
type ActionOf<P> =
  P extends Policy<infer Module, infer Rules> ? `${Module}.${Extract<keyof Rules, string>}` : never;

type RuleOf<A extends string, P> =
  P extends Policy<infer Module, infer Rules>
    ? A extends `${Module}.${infer Name}`
      ? Name extends keyof Rules
        ? Rules[Name]
        : never
      : never
    : never;

/** `[]` when the rule ignores the resource, `[resource]` when it needs one. */
type ResourceArgs<R> = R extends (actor: Actor, ...rest: infer Rest) => boolean ? Rest : never;

export type Can<P> = <A extends ActionOf<P>>(
  actor: Actor | null | undefined,
  action: A,
  ...resource: ResourceArgs<RuleOf<A, P>>
) => boolean;

/** Every action a registered policy declares, such as `users.list` or `sessions.revoke`. */
export type Action = ActionOf<RegisteredPolicy>;

/**
 * Builds a checker over the given policies. Deny by default: no actor, an action no policy
 * declares, or a rule that returns anything but `true` all answer `false`.
 */
export function createCan<P extends AnyPolicy>(policies: readonly P[]): Can<P> {
  const rules = new Map<string, (actor: Actor, resource: unknown) => boolean>();
  const modules = new Set<string>();

  for (const { module, rules: moduleRules } of policies) {
    if (module === '' || module.includes('.')) {
      throw new Error(`Invalid policy module name "${module}"`);
    }
    if (modules.has(module)) {
      throw new Error(`Two policies are registered for module "${module}"`);
    }
    modules.add(module);
    for (const [name, rule] of Object.entries(moduleRules)) {
      rules.set(`${module}.${name}`, rule as (actor: Actor, resource: unknown) => boolean);
    }
  }

  function check(actor: Actor | null | undefined, action: string, ...resource: unknown[]) {
    if (!actor) return false;
    const rule = rules.get(action);
    if (!rule) return false;
    return rule(actor, resource[0]) === true;
  }

  return check;
}

/**
 * "May this actor do this action on this resource?" The one permission check, shared by the API
 * (the authority) and the panel (which only hides UI). Pass the loaded resource, not an id from
 * the request.
 */
export const can: Can<RegisteredPolicy> = createCan<RegisteredPolicy>(Object.values(registry));

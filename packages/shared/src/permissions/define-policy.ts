import type { Actor } from './types.js';

/**
 * One permission rule. Return `true` to allow; anything else denies. Rules with no second
 * parameter ignore the resource; rules that declare one make `can()` require it.
 */
export type Rule<Resource = never> = (actor: Actor, resource: Resource) => boolean;

export interface Policy<Module extends string, Rules extends Record<string, Rule>> {
  readonly module: Module;
  readonly rules: Rules;
}

/**
 * Declares a module's rules. Action names become `<module>.<rule>`, for example `users.list`.
 * Register the result with one line in `registry.ts`.
 */
export function definePolicy<const Module extends string, const Rules extends Record<string, Rule>>(
  module: Module,
  rules: Rules,
): Policy<Module, Rules> {
  return Object.freeze({ module, rules: Object.freeze({ ...rules }) });
}

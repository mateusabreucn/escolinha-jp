import { can, type Actor } from '@escolinha/shared';

/**
 * Whether the "Novo post" action is shown: management, admin and coaches (M8-D3).
 * The API enforces target and flag scope on every write.
 */
export function canCreatePost(actor: Actor | null): boolean {
  return can(actor, 'posts.create', {
    targets: [{ kind: 'group', groupId: 'any' }],
    scope: { coachedGroupIds: ['any'] },
  });
}

/** Whether the user may pin posts at the top of the Mural: management and admin only (M8-D3, D4). */
export function canPinPost(actor: Actor | null): boolean {
  return can(actor, 'posts.pin');
}

/** Whether the user may target "Todos" or roles (management and admin only; coaches stay in scope, M8-D3). */
export function canTargetAllOrRoles(actor: Actor | null): boolean {
  return can(actor, 'posts.create', {
    targets: [{ kind: 'everyone' }],
  });
}

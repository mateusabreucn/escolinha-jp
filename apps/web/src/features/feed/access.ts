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

/** Whether the user may publish posts to the public site: management and admin only (M8-D7). */
export function canMakePostPublic(actor: Actor | null): boolean {
  return can(actor, 'posts.makePublic');
}

/** Whether the user may target "Todos" or roles (management and admin only; coaches stay in scope, M8-D3). */
export function canTargetAllOrRoles(actor: Actor | null): boolean {
  return can(actor, 'posts.create', {
    targets: [{ kind: 'everyone' }],
  });
}

/** Whether the user may moderate (remove) other users' comments: management and admin only (M8-D10). */
export function canModerateComments(actor: Actor | null): boolean {
  return actor !== null && (actor.roles.includes('management') || actor.roles.includes('admin'));
}

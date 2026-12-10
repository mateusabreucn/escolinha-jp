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

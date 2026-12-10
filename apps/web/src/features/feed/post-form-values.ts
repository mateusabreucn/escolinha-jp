import type {
  PatchApiPostsByIdData,
  PostApiPostsData,
  PostDetail,
  PostTargetDetail,
} from '@escolinha/api-client';
import {
  feedErrorLabels,
  POST_BODY_MAX_LENGTH,
  POST_TITLE_MAX_LENGTH,
  type PostTarget,
  type PostType,
} from '@escolinha/shared';

/** Types offered when creating a post in M8-19 ("poll" is added by M8-20). */
export const COMPOSER_POST_TYPES = ['notice', 'news', 'achievement'] as const;

export interface PostFormValues {
  type: PostType;
  title: string;
  body: string;
  targets: PostTarget[];
  important: boolean;
  pinned: boolean;
  commentsOpen: boolean;
}

export interface PostFormErrors {
  title?: string;
  body?: string;
  targets?: string;
}

export const EMPTY_POST_VALUES: PostFormValues = {
  type: 'notice',
  title: '',
  body: '',
  targets: [],
  important: false,
  pinned: false,
  commentsOpen: true,
};

export function targetKey(target: PostTarget): string {
  switch (target.kind) {
    case 'everyone':
      return 'everyone';
    case 'role':
      return `role:${target.role}`;
    case 'group':
      return `group:${target.groupId}`;
    case 'athlete':
      return `athlete:${target.athleteId}`;
  }
}

export function stripTargetDetail(target: PostTargetDetail): PostTarget {
  switch (target.kind) {
    case 'everyone':
      return { kind: 'everyone' };
    case 'role':
      return { kind: 'role', role: target.role };
    case 'group':
      return { kind: 'group', groupId: target.groupId };
    case 'athlete':
      return { kind: 'athlete', athleteId: target.athleteId };
  }
}

export function valuesOfPost(post: PostDetail): PostFormValues {
  return {
    type: post.type,
    title: post.title,
    body: post.body ?? '',
    targets: (post.targets ?? []).map(stripTargetDetail),
    important: post.important,
    pinned: post.pinnedAt !== null,
    commentsOpen: post.commentsOpen,
  };
}

export function targetsEqual(a: readonly PostTarget[], b: readonly PostTarget[]): boolean {
  if (a.length !== b.length) return false;
  const setA = new Set(a.map(targetKey));
  if (setA.size !== b.length) return false;
  return b.every((target) => setA.has(targetKey(target)));
}

export function validatePostForm(values: PostFormValues): PostFormErrors {
  const errors: PostFormErrors = {};
  const trimmedTitle = values.title.trim();
  const trimmedBody = values.body.trim();

  if (trimmedTitle.length === 0) {
    errors.title = 'Informe o título da publicação.';
  } else if (trimmedTitle.length > POST_TITLE_MAX_LENGTH) {
    errors.title = `O título deve ter no máximo ${POST_TITLE_MAX_LENGTH} caracteres.`;
  }

  if (values.type !== 'poll' && trimmedBody.length === 0) {
    errors.body = feedErrorLabels.body_required;
  } else if (trimmedBody.length > POST_BODY_MAX_LENGTH) {
    errors.body = 'O texto deve ter no máximo 5.000 caracteres.';
  }

  if (values.targets.length === 0) {
    errors.targets = 'Escolha ao menos um destino.';
  } else if (values.targets.some((t) => t.kind === 'everyone') && values.targets.length > 1) {
    errors.targets = 'O destino "Todos" não pode ser combinado com outros destinos.';
  }

  return errors;
}

export function createBodyOf(
  values: PostFormValues,
  options: { canPin: boolean },
): PostApiPostsData['body'] {
  const trimmedBody = values.body.trim();
  const payload: PostApiPostsData['body'] = {
    type: values.type,
    title: values.title.trim(),
    body: trimmedBody.length > 0 ? trimmedBody : null,
    targets: values.targets,
    important: values.important,
    commentsOpen: values.commentsOpen,
  };
  if (options.canPin && values.pinned) {
    payload.pinned = true;
  }
  return payload;
}

/**
 * Builds a minimal `PATCH /api/posts/:id` body containing ONLY changed fields.
 * Resending unchanged poll options on a voted poll triggers 409 `poll_options_locked`,
 * and resending an unchanged past closing time triggers 400 `poll_closes_in_past`.
 */
export function changesBetweenPosts(
  initial: PostFormValues,
  current: PostFormValues,
  options: { canPin: boolean },
): PatchApiPostsByIdData['body'] {
  const changes: PatchApiPostsByIdData['body'] = {};

  const nextTitle = current.title.trim();
  if (nextTitle !== initial.title.trim()) {
    changes.title = nextTitle;
  }

  const nextBody = current.body.trim();
  if (nextBody !== initial.body.trim()) {
    changes.body = nextBody.length > 0 ? nextBody : null;
  }

  if (!targetsEqual(initial.targets, current.targets)) {
    changes.targets = current.targets;
  }

  if (current.important !== initial.important) {
    changes.important = current.important;
  }

  if (options.canPin && current.pinned !== initial.pinned) {
    changes.pinned = current.pinned;
  }

  if (current.commentsOpen !== initial.commentsOpen) {
    changes.commentsOpen = current.commentsOpen;
  }

  return changes;
}

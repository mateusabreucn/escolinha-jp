import type {
  PatchApiPostsByIdData,
  PostApiPostsData,
  PostDetail,
  PostTargetDetail,
} from '@escolinha/api-client';
import {
  feedErrorLabels,
  isEveryoneOnly,
  POLL_MAX_OPTIONS,
  POLL_MIN_OPTIONS,
  POLL_OPTION_LABEL_MAX_LENGTH,
  POST_BODY_MAX_LENGTH,
  POST_TITLE_MAX_LENGTH,
  POST_TYPES,
  type PostTarget,
  type PostType,
} from '@escolinha/shared';

/** Types offered when creating a post (M8-D1, M8-20). */
export const COMPOSER_POST_TYPES = POST_TYPES;

export interface PollOptionDraft {
  localId: string;
  label: string;
}

export interface PostFormValues {
  type: PostType;
  title: string;
  body: string;
  targets: PostTarget[];
  important: boolean;
  pinned: boolean;
  isPublic: boolean;
  commentsOpen: boolean;
  pollOptions: PollOptionDraft[];
  pollMultiple: boolean;
  pollClosesDate: string;
  pollClosesTime: string;
}

export interface PostFormErrors {
  title?: string;
  body?: string;
  targets?: string;
  pollOptions?: string;
  pollClosesAt?: string;
}

export const EMPTY_POST_VALUES: PostFormValues = {
  type: 'notice',
  title: '',
  body: '',
  targets: [],
  important: false,
  pinned: false,
  isPublic: false,
  commentsOpen: true,
  pollOptions: [],
  pollMultiple: false,
  pollClosesDate: '',
  pollClosesTime: '',
};

const rioVerdeClock = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Sao_Paulo',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

/** Splits an ISO timestamp into Rio Verde (America/Sao_Paulo) date (`YYYY-MM-DD`) and time (`HH:mm`). */
export function pollWallTimeOf(instant: string | number): { date: string; time: string } {
  const part = Object.fromEntries(
    rioVerdeClock.formatToParts(new Date(instant)).map((p) => [p.type, p.value]),
  );
  return { date: `${part.year}-${part.month}-${part.day}`, time: `${part.hour}:${part.minute}` };
}

function rioVerdeOffsetAt(instant: number): number {
  const { date, time } = pollWallTimeOf(instant);
  return Date.parse(`${date}T${time}:00Z`) - instant;
}

/** Converts a Rio Verde (America/Sao_Paulo) date and time to an ISO 8601 UTC timestamp. */
export function pollInstantOf(date: string, time: string): string | null {
  const trimmedDate = date.trim();
  const trimmedTime = time.trim();
  if (!trimmedDate || !trimmedTime) return null;
  const asUtc = Date.parse(`${trimmedDate}T${trimmedTime}:00Z`);
  if (Number.isNaN(asUtc)) return null;
  const guess = asUtc - rioVerdeOffsetAt(asUtc);
  return new Date(asUtc - rioVerdeOffsetAt(guess)).toISOString();
}

export function pollClosesAtOf(
  values: Pick<PostFormValues, 'pollClosesDate' | 'pollClosesTime'>,
): string | null {
  return pollInstantOf(values.pollClosesDate, values.pollClosesTime);
}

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
  const poll = post.poll;
  const closesWall = poll?.closesAt ? pollWallTimeOf(poll.closesAt) : null;
  const pollOptions: PollOptionDraft[] = poll
    ? [...poll.options]
        .sort((a, b) => a.position - b.position)
        .map((option) => ({ localId: option.id, label: option.label }))
    : [];

  return {
    type: post.type,
    title: post.title,
    body: post.body ?? '',
    targets: (post.targets ?? []).map(stripTargetDetail),
    important: post.important,
    pinned: post.pinnedAt !== null,
    isPublic: post.isPublic,
    commentsOpen: post.commentsOpen,
    pollOptions,
    pollMultiple: poll?.multiple ?? false,
    pollClosesDate: closesWall?.date ?? '',
    pollClosesTime: closesWall?.time ?? '',
  };
}

export function targetsEqual(a: readonly PostTarget[], b: readonly PostTarget[]): boolean {
  if (a.length !== b.length) return false;
  const setA = new Set(a.map(targetKey));
  if (setA.size !== b.length) return false;
  return b.every((target) => setA.has(targetKey(target)));
}

function pollOptionsEqual(a: readonly PollOptionDraft[], b: readonly PollOptionDraft[]): boolean {
  if (a.length !== b.length) return false;
  return a.every((option, index) => option.label.trim() === b[index]?.label.trim());
}

export interface ValidatePostFormOptions {
  now?: Date;
  initialPollClosesAt?: string | null;
  pollOptionsLocked?: boolean;
}

export function validatePostForm(
  values: PostFormValues,
  options: ValidatePostFormOptions = {},
): PostFormErrors {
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

  if (values.type === 'poll') {
    if (!options.pollOptionsLocked) {
      const trimmedLabels = values.pollOptions.map((option) => option.label.trim());
      const nonEmptyCount = trimmedLabels.filter((label) => label.length > 0).length;

      if (nonEmptyCount < POLL_MIN_OPTIONS || values.pollOptions.length > POLL_MAX_OPTIONS) {
        errors.pollOptions = feedErrorLabels.invalid_poll_options;
      } else if (trimmedLabels.some((label) => label.length === 0)) {
        errors.pollOptions = 'Preencha ou remova as opções em branco.';
      } else if (trimmedLabels.some((label) => label.length > POLL_OPTION_LABEL_MAX_LENGTH)) {
        errors.pollOptions = `Cada opção deve ter no máximo ${POLL_OPTION_LABEL_MAX_LENGTH} caracteres.`;
      }
    }

    const hasDate = values.pollClosesDate.trim().length > 0;
    const hasTime = values.pollClosesTime.trim().length > 0;
    if (hasDate && !hasTime) {
      errors.pollClosesAt = 'Informe a hora de encerramento.';
    } else if (!hasDate && hasTime) {
      errors.pollClosesAt = 'Informe a data de encerramento.';
    } else if (hasDate && hasTime) {
      const closesAtIso = pollClosesAtOf(values);
      if (!closesAtIso) {
        errors.pollClosesAt = 'Informe uma data e hora válidas.';
      } else if (closesAtIso !== options.initialPollClosesAt) {
        const nowMs = (options.now ?? new Date()).getTime();
        if (Date.parse(closesAtIso) <= nowMs) {
          errors.pollClosesAt = feedErrorLabels.poll_closes_in_past;
        }
      }
    }
  }

  return errors;
}

export function createBodyOf(
  values: PostFormValues,
  options: { canPin: boolean; canMakePublic: boolean },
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
  if (
    options.canMakePublic &&
    values.isPublic &&
    values.type !== 'poll' &&
    isEveryoneOnly(values.targets)
  ) {
    payload.isPublic = true;
  }
  if (values.type === 'poll') {
    payload.pollOptions = values.pollOptions.map((option) => option.label.trim());
    payload.pollMultiple = values.pollMultiple;
    const closesAt = pollClosesAtOf(values);
    if (closesAt !== null) {
      payload.pollClosesAt = closesAt;
    }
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
  options: { canPin: boolean; canMakePublic: boolean; pollOptionsLocked?: boolean },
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

  if (options.canMakePublic && current.isPublic !== initial.isPublic) {
    changes.isPublic = current.isPublic;
  }

  if (current.commentsOpen !== initial.commentsOpen) {
    changes.commentsOpen = current.commentsOpen;
  }

  if (current.type === 'poll') {
    if (!options.pollOptionsLocked) {
      if (!pollOptionsEqual(initial.pollOptions, current.pollOptions)) {
        changes.pollOptions = current.pollOptions.map((option) => option.label.trim());
      }
      if (current.pollMultiple !== initial.pollMultiple) {
        changes.pollMultiple = current.pollMultiple;
      }
    }

    const initialClosesAt = pollClosesAtOf(initial);
    const nextClosesAt = pollClosesAtOf(current);
    if (nextClosesAt !== initialClosesAt) {
      changes.pollClosesAt = nextClosesAt;
    }
  }

  return changes;
}

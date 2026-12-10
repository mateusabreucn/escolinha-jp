import { getApiPostsByIdOptions } from '@escolinha/api-client';
import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { Link, useParams } from 'react-router';
import { readApiError } from '@/features/auth/api-error';
import { useCurrentActor } from '@/features/auth/use-current-actor';
import { LoadingNote, RetryNote } from '@/features/groups/ui-parts';
import { canCreatePost } from './access';
import {
  EDIT_POST_TITLE,
  NEW_POST_TITLE,
  NO_ACCESS,
  POST_LOAD_ERROR,
  POST_NOT_FOUND,
} from './labels';
import { PostComposerForm } from './post-composer-form';

function BackToMural() {
  return (
    <Link
      to="/mural"
      className="flex min-h-11 items-center self-start text-sm font-medium text-primary underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
    >
      Voltar ao mural
    </Link>
  );
}

function ComposerScreen({ title, children }: { title: string; children: ReactNode }) {
  const { actor, status } = useCurrentActor();

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-4">
      <h1 className="text-2xl font-semibold">{title}</h1>
      {status === 'loading' ? (
        <LoadingNote />
      ) : canCreatePost(actor) ? (
        children
      ) : (
        <p>{NO_ACCESS}</p>
      )}
    </div>
  );
}

export function NewPostPage() {
  return (
    <ComposerScreen title={NEW_POST_TITLE}>
      <PostComposerForm />
    </ComposerScreen>
  );
}

function EditPostLoader() {
  const { id } = useParams<{ id: string }>();

  const postQuery = useQuery({
    ...getApiPostsByIdOptions({ path: { id: id ?? '' } }),
    enabled: Boolean(id),
    retry: false,
  });

  if (!id) {
    return (
      <>
        <p>{POST_NOT_FOUND}</p>
        <BackToMural />
      </>
    );
  }

  if (postQuery.isPending) {
    return <LoadingNote />;
  }

  if (postQuery.isError) {
    const apiError = readApiError(postQuery.error);
    if (apiError?.code === 'post_not_found' || apiError?.code === 'not_found') {
      return (
        <>
          <p>{POST_NOT_FOUND}</p>
          <BackToMural />
        </>
      );
    }
    if (apiError?.code === 'forbidden') {
      return <p>{NO_ACCESS}</p>;
    }
    return <RetryNote message={POST_LOAD_ERROR} onRetry={() => void postQuery.refetch()} />;
  }

  const post = postQuery.data;
  if (!post.canEdit) {
    return (
      <>
        <p>{NO_ACCESS}</p>
        <BackToMural />
      </>
    );
  }

  return <PostComposerForm key={post.id} post={post} />;
}

export function EditPostPage() {
  return (
    <ComposerScreen title={EDIT_POST_TITLE}>
      <EditPostLoader />
    </ComposerScreen>
  );
}

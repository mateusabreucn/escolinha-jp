import { getApiPostsByIdOptions } from '@escolinha/api-client';
import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useParams } from 'react-router';
import { Page } from '@/components/ui/page';
import { readApiError } from '@/features/auth/api-error';
import { useCurrentActor } from '@/features/auth/use-current-actor';
import { LoadingNote, RetryNote } from '@/features/groups/ui-parts';
import { canCreatePost } from './access';
import {
  BACK_TO_MURAL,
  EDIT_POST_TITLE,
  NEW_POST_TITLE,
  NO_ACCESS,
  POST_LOAD_ERROR,
  POST_NOT_FOUND,
} from './labels';
import { PostComposerForm } from './post-composer-form';

function ComposerScreen({ title, children }: { title: string; children: ReactNode }) {
  const { actor, status } = useCurrentActor();

  return (
    <Page title={title} back={BACK_TO_MURAL} width="form">
      {status === 'loading' ? (
        <LoadingNote />
      ) : canCreatePost(actor) ? (
        children
      ) : (
        <p>{NO_ACCESS}</p>
      )}
    </Page>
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
    return <p>{POST_NOT_FOUND}</p>;
  }

  if (postQuery.isPending) {
    return <LoadingNote />;
  }

  if (postQuery.isError) {
    const apiError = readApiError(postQuery.error);
    if (apiError?.code === 'post_not_found' || apiError?.code === 'not_found') {
      return <p>{POST_NOT_FOUND}</p>;
    }
    if (apiError?.code === 'forbidden') {
      return <p>{NO_ACCESS}</p>;
    }
    return <RetryNote message={POST_LOAD_ERROR} onRetry={() => void postQuery.refetch()} />;
  }

  const post = postQuery.data;
  if (!post.canEdit) {
    return <p>{NO_ACCESS}</p>;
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

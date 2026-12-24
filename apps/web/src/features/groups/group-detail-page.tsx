import {
  getApiGroupsByIdOptions,
  getApiGroupsByIdQueryKey,
  postApiGroupsByIdAssumeMutation,
  type Group,
} from '@escolinha/api-client';
import { can, type Actor } from '@escolinha/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { useParams } from 'react-router';
import { Button } from '@/components/ui/button';
import { Page } from '@/components/ui/page';
import { toast } from '@/components/ui/sonner';
import { TabBar } from '@/components/ui/tab-bar';
import { readApiError } from '@/features/auth/api-error';
import { useCurrentActor } from '@/features/auth/use-current-actor';
import { CoachesTab } from './coaches-tab';
import { GroupFormDialog } from './group-form-dialog';
import { groupRefOf, isMyGroup } from './group-ref';
import { GroupStatusDialog } from './group-status-dialog';
import { assumeErrorMessage, GROUPS_NAV_LABEL, NO_ACCESS } from './labels';
import { MembersTab } from './members-tab';
import { SuggestionsTab } from './suggestions-tab';
import { Badge, GroupSwatch, LoadingNote, RetryNote } from './ui-parts';
import { useInvalidateGroups } from './use-groups';

type TabId = 'members' | 'coaches' | 'suggestions';

const TAB_LABELS: Record<TabId, string> = {
  members: 'Atletas',
  coaches: 'Treinadores',
  suggestions: 'Sugestões',
};

/** `Categoria Sub-14 · Nível Iniciante · Corridas`, or a sentence when there are no hints. */
function hintsText(group: Group): string {
  const parts = [
    group.recommendedCategory && `Categoria ${group.recommendedCategory.name}`,
    group.recommendedLevel && `Nível ${group.recommendedLevel.name}`,
    ...group.modalities.map((modality) => modality.name),
  ].filter((part): part is string => Boolean(part));
  return parts.length > 0 ? parts.join(' · ') : 'Sem dicas de categoria, nível ou modalidade.';
}

const BACK_TO_GROUPS = { to: '/grupos', label: GROUPS_NAV_LABEL };

/** The page while the group is not on screen: loading, missing or refused. */
function GroupFrame({ children }: { children: ReactNode }) {
  return (
    <Page title="Grupo" back={BACK_TO_GROUPS}>
      {children}
    </Page>
  );
}

type OpenDialog = 'edit' | 'deactivate' | 'reactivate' | null;

function GroupView({ group, actor }: { group: Group; actor: Actor }) {
  const [selected, setSelected] = useState<TabId>('members');
  const [dialog, setDialog] = useState<OpenDialog>(null);

  const ref = groupRefOf(group);
  // A deactivated group is read only, whoever asks: only "Reativar" is left (M5-D16).
  const canEdit = group.active && can(actor, 'groups.update', ref);
  const canManageMembers = group.active && can(actor, 'groups.manageMembers', ref);
  const canManageCoaches = group.active && can(actor, 'groups.manageCoaches', ref);
  const canToggle = can(actor, 'groups.deactivate', ref);
  // For a coach who is not on the group yet, to take it over (M5-D3).
  const canAssume = group.active && can(actor, 'groups.assume', ref) && !isMyGroup(actor, group);

  const invalidate = useInvalidateGroups();
  const queryClient = useQueryClient();
  // Kept here and not by the button: a refusal stays readable when the reload takes the button away.
  const assume = useMutation({
    ...postApiGroupsByIdAssumeMutation(),
    // The returned group goes on screen with the note, without waiting for the reload.
    onSuccess: (updated) => {
      queryClient.setQueryData(getApiGroupsByIdQueryKey({ path: { id: group.id } }), updated);
      toast.success('Você agora é treinador(a) deste grupo.');
    },
    onError: (error) => toast.error(assumeErrorMessage(error)),
    onSettled: () => void invalidate(),
  });

  const tabs: TabId[] = group.active
    ? ['members', 'coaches', 'suggestions']
    : ['members', 'coaches'];
  const current = tabs.includes(selected) ? selected : 'members';

  return (
    <Page
      title={group.name}
      back={BACK_TO_GROUPS}
      description={
        <span className="flex flex-wrap items-center gap-2">
          <GroupSwatch color={group.color} className="size-4" />
          {!group.active && <Badge>Desativado</Badge>}
          <span className="min-w-0 [overflow-wrap:anywhere]">{hintsText(group)}</span>
        </span>
      }
      actions={
        <>
          {canEdit && (
            <Button variant="secondary" onClick={() => setDialog('edit')}>
              Editar grupo
            </Button>
          )}
          {canToggle && group.active && (
            <Button variant="secondary" onClick={() => setDialog('deactivate')}>
              Desativar grupo
            </Button>
          )}
          {canToggle && !group.active && (
            <Button onClick={() => setDialog('reactivate')}>Reativar grupo</Button>
          )}
          {canAssume && (
            <Button
              disabled={assume.isPending}
              onClick={() => assume.mutate({ path: { id: group.id } })}
            >
              {assume.isPending ? 'Assumindo…' : 'Assumir grupo'}
            </Button>
          )}
        </>
      }
      toolbar={
        <TabBar
          label="Seções do grupo"
          prefix="group"
          tabs={tabs.map((id) => ({ id, label: TAB_LABELS[id] }))}
          current={current}
          onSelect={setSelected}
        />
      }
    >
      {!group.active && (
        <p className="text-sm">Este grupo está desativado. Reative para fazer alterações.</p>
      )}
      <div
        role="tabpanel"
        id={`group-panel-${current}`}
        aria-labelledby={`group-tab-${current}`}
        className="flex flex-1 flex-col gap-4"
      >
        {current === 'members' && <MembersTab group={group} canManage={canManageMembers} />}
        {current === 'coaches' && (
          <CoachesTab
            group={group}
            canManage={canManageCoaches}
            // Shown up here: leaving may take the whole manage block of the tab away.
            onSaved={(left) => {
              if (left) toast.success('Você saiu deste grupo.');
            }}
          />
        )}
        {current === 'suggestions' && <SuggestionsTab group={group} canManage={canManageMembers} />}
      </div>

      {dialog === 'edit' && <GroupFormDialog group={group} onClose={() => setDialog(null)} />}
      {(dialog === 'deactivate' || dialog === 'reactivate') && (
        <GroupStatusDialog
          kind={dialog}
          group={group}
          onDone={() =>
            toast.success(dialog === 'deactivate' ? 'Grupo desativado.' : 'Grupo reativado.')
          }
          onClose={() => setDialog(null)}
        />
      )}
    </Page>
  );
}

function GroupLoader({ id, actor }: { id: string; actor: Actor }) {
  const query = useQuery({ ...getApiGroupsByIdOptions({ path: { id } }), retry: false });

  let body: ReactNode;
  if (query.isError) {
    const code = readApiError(query.error)?.code;
    // `validation_failed` on this read is the id in the address: it takes nothing else.
    body =
      code === 'group_not_found' || code === 'validation_failed' ? (
        <p>Grupo não encontrado.</p>
      ) : (
        <RetryNote
          message="Não foi possível carregar o grupo."
          onRetry={() => void query.refetch()}
        />
      );
  } else if (query.isPending) {
    body = <LoadingNote />;
  } else {
    return <GroupView group={query.data} actor={actor} />;
  }
  return <GroupFrame>{body}</GroupFrame>;
}

export function GroupDetailPage() {
  const { id = '' } = useParams();
  const { actor, status } = useCurrentActor();
  const allowed = actor !== null && can(actor, 'groups.list');

  if (status !== 'loading' && allowed) return <GroupLoader id={id} actor={actor} />;
  return <GroupFrame>{status === 'loading' ? <LoadingNote /> : <p>{NO_ACCESS}</p>}</GroupFrame>;
}

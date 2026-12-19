import {
  getApiGroupsByIdOptions,
  getApiGroupsByIdQueryKey,
  postApiGroupsByIdAssumeMutation,
  type Group,
} from '@escolinha/api-client';
import { can, type Actor } from '@escolinha/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronLeft } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { Link, useParams } from 'react-router';
import { Button } from '@/components/ui/button';
import { readApiError } from '@/features/auth/api-error';
import { useCurrentActor } from '@/features/auth/use-current-actor';
import { cn } from '@/lib/utils';
import { CoachesTab } from './coaches-tab';
import { GroupFormDialog } from './group-form-dialog';
import { groupRefOf, isMyGroup } from './group-ref';
import { GroupStatusDialog } from './group-status-dialog';
import { assumeErrorMessage, GROUPS_NAV_LABEL, NO_ACCESS } from './labels';
import { MembersTab } from './members-tab';
import { SuggestionsTab } from './suggestions-tab';
import { Badge, FormError, GroupSwatch, LoadingNote, RetryNote, StatusNote } from './ui-parts';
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

function TabBar({
  tabs,
  current,
  onSelect,
}: {
  tabs: readonly TabId[];
  current: TabId;
  onSelect: (tab: TabId) => void;
}) {
  return (
    <div
      role="tablist"
      aria-label="Seções do grupo"
      className="-mx-4 flex overflow-x-auto border-b border-border px-4"
    >
      {tabs.map((tab) => {
        const selected = tab === current;
        return (
          <button
            key={tab}
            type="button"
            role="tab"
            id={`group-tab-${tab}`}
            aria-selected={selected}
            aria-controls={`group-panel-${tab}`}
            className={cn(
              'min-h-11 min-w-28 flex-1 whitespace-nowrap border-b-2 px-4 text-sm font-medium focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-primary',
              selected
                ? 'border-primary text-primary'
                : 'border-transparent text-muted-foreground hover:text-foreground',
            )}
            onClick={() => onSelect(tab)}
          >
            {TAB_LABELS[tab]}
          </button>
        );
      })}
    </div>
  );
}

function BackToGroups() {
  return (
    <Link
      to="/grupos"
      className="flex min-h-11 items-center gap-1 self-start text-sm font-medium text-primary underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
    >
      <ChevronLeft aria-hidden className="size-4" />
      {GROUPS_NAV_LABEL}
    </Link>
  );
}

type OpenDialog = 'edit' | 'deactivate' | 'reactivate' | null;

function GroupView({ group, actor }: { group: Group; actor: Actor }) {
  const [selected, setSelected] = useState<TabId>('members');
  const [dialog, setDialog] = useState<OpenDialog>(null);
  const [notice, setNotice] = useState<string | null>(null);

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
      setNotice('Você agora é treinador(a) deste grupo.');
    },
    onSettled: () => void invalidate(),
  });

  const tabs: TabId[] = group.active
    ? ['members', 'coaches', 'suggestions']
    : ['members', 'coaches'];
  const current = tabs.includes(selected) ? selected : 'members';

  return (
    <>
      <BackToGroups />
      <div className="flex flex-col gap-1">
        <div className="flex flex-wrap items-center gap-2">
          <GroupSwatch color={group.color} className="size-5" />
          <h1 className="min-w-0 break-words text-2xl font-semibold">{group.name}</h1>
          {!group.active && <Badge>Desativado</Badge>}
        </div>
        <p className="text-sm text-muted-foreground">{hintsText(group)}</p>
      </div>

      {!group.active && (
        <p className="text-sm">Este grupo está desativado. Reative para fazer alterações.</p>
      )}
      {notice && <StatusNote>{notice}</StatusNote>}
      {assume.isError && <FormError>{assumeErrorMessage(assume.error)}</FormError>}
      {canAssume && (
        <Button
          className="w-full sm:w-auto sm:self-start"
          disabled={assume.isPending}
          onClick={() => assume.mutate({ path: { id: group.id } })}
        >
          {assume.isPending ? 'Assumindo…' : 'Assumir grupo'}
        </Button>
      )}

      {(canEdit || canToggle) && (
        <div className="flex flex-col gap-2 sm:flex-row">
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
        </div>
      )}

      <TabBar tabs={tabs} current={current} onSelect={setSelected} />
      <div role="tabpanel" id={`group-panel-${current}`} aria-labelledby={`group-tab-${current}`}>
        {current === 'members' && <MembersTab group={group} canManage={canManageMembers} />}
        {current === 'coaches' && (
          <CoachesTab
            group={group}
            canManage={canManageCoaches}
            // Shown up here: leaving may take the whole manage block of the tab away.
            onSaved={(left) => setNotice(left ? 'Você saiu deste grupo.' : null)}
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
            setNotice(dialog === 'deactivate' ? 'Grupo desativado.' : 'Grupo reativado.')
          }
          onClose={() => setDialog(null)}
        />
      )}
    </>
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
        <div className="flex flex-col items-start gap-3">
          <p>Grupo não encontrado.</p>
          <BackToGroups />
        </div>
      ) : (
        <RetryNote
          message="Não foi possível carregar o grupo."
          onRetry={() => void query.refetch()}
        />
      );
  } else if (query.isPending) {
    body = <LoadingNote />;
  } else {
    body = <GroupView group={query.data} actor={actor} />;
  }
  return body;
}

export function GroupDetailPage() {
  const { id = '' } = useParams();
  const { actor, status } = useCurrentActor();
  const allowed = actor !== null && can(actor, 'groups.list');

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-4">
      {status === 'loading' ? (
        <LoadingNote />
      ) : allowed ? (
        <GroupLoader id={id} actor={actor} />
      ) : (
        <p>{NO_ACCESS}</p>
      )}
    </div>
  );
}

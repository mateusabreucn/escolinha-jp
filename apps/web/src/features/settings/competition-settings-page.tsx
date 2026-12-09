import {
  client,
  getApiSettingsCompetitionsOptions,
  getApiSettingsCompetitionsQueryKey,
  patchApiSettingsCompetitionsMutation,
  putApiSettingsCompetitionsTravelTemplateMutation,
  type CompetitionSettings,
} from '@escolinha/api-client';
import { can } from '@escolinha/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft } from 'lucide-react';
import { useState, type ChangeEvent } from 'react';
import { Link } from 'react-router';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { messageForError } from '@/features/auth/api-error';
import { useCurrentActor } from '@/features/auth/use-current-actor';
import { FormError, LoadingNote, RetryNote, StatusNote } from '@/features/groups/ui-parts';
import { formatDateTime } from '@/lib/format-date-time';
import { NO_ACCESS } from './labels';

const TITLE = 'Competições';
const SAVED = 'Configurações salvas.';
const NOTHING_TO_SAVE = 'Nenhuma alteração para salvar.';
const LOAD_ERROR = 'Não foi possível carregar as configurações.';
const SAVE_ERROR = 'Não foi possível salvar as configurações. Tente novamente.';
const UPLOAD_ERROR = 'Não foi possível enviar o modelo. Tente novamente.';
const BAD_FILE = 'Envie um arquivo PDF de até 10 MB.';
const MAX_TEMPLATE_BYTES = 10 * 1024 * 1024;
/** The API's own pt-BR texts shown as they come. */
const API_CODES = [
  'validation_failed',
  'invalid_file',
  'file_too_large',
  'file_type_not_allowed',
  'forbidden',
];

const isPdf = (file: File) => file.type === 'application/pdf' || /\.pdf$/i.test(file.name);

/** The template route itself: same origin and session cookie, opened in a new tab. */
const templateUrl = () => client.buildUrl({ url: '/api/settings/competitions/travel-template' });

function ClubForm({ settings }: { settings: CompetitionSettings }) {
  const queryClient = useQueryClient();
  const [code, setCode] = useState(settings.cbatClubCode ?? '');
  const [acronym, setAcronym] = useState(settings.cbatClubAcronym ?? '');
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const save = useMutation({
    ...patchApiSettingsCompetitionsMutation(),
    onSuccess: (saved) => {
      queryClient.setQueryData(getApiSettingsCompetitionsQueryKey(), saved);
      setCode(saved.cbatClubCode ?? '');
      setAcronym(saved.cbatClubAcronym ?? '');
      setNotice({ ok: true, text: SAVED });
    },
    onError: (error) =>
      setNotice({ ok: false, text: messageForError(error, API_CODES, SAVE_ERROR) }),
  });

  function submit(event: { preventDefault: () => void }) {
    event.preventDefault();
    setNotice(null);
    // Only what changed goes; an empty text clears the value (M7-D31).
    const body: { cbatClubCode?: string; cbatClubAcronym?: string } = {};
    if (code.trim() !== (settings.cbatClubCode ?? '')) body.cbatClubCode = code.trim();
    if (acronym.trim() !== (settings.cbatClubAcronym ?? '')) body.cbatClubAcronym = acronym.trim();
    if (Object.keys(body).length === 0) {
      setNotice({ ok: true, text: NOTHING_TO_SAVE });
      return;
    }
    save.mutate({ body });
  }

  return (
    <form noValidate onSubmit={submit} className="flex flex-col gap-4">
      <div className="flex min-w-0 flex-col gap-1">
        <Label htmlFor="club-code">Código do clube na CBAt</Label>
        <Input
          id="club-code"
          autoComplete="off"
          maxLength={20}
          value={code}
          onChange={(event) => setCode(event.target.value)}
        />
      </div>
      <div className="flex min-w-0 flex-col gap-1">
        <Label htmlFor="club-acronym">Sigla do clube</Label>
        <Input
          id="club-acronym"
          autoComplete="off"
          maxLength={15}
          aria-describedby="club-acronym-hint"
          value={acronym}
          onChange={(event) => setAcronym(event.target.value)}
        />
        <p id="club-acronym-hint" className="text-sm text-muted-foreground">
          É a sigla que aparece nas súmulas de resultado.
        </p>
      </div>
      {notice &&
        (notice.ok ? <StatusNote>{notice.text}</StatusNote> : <FormError>{notice.text}</FormError>)}
      <Button type="submit" className="w-full sm:w-auto sm:self-start" disabled={save.isPending}>
        {save.isPending ? 'Salvando…' : 'Salvar'}
      </Button>
    </form>
  );
}

function TemplateSection({ settings }: { settings: CompetitionSettings }) {
  const queryClient = useQueryClient();
  const [problem, setProblem] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const upload = useMutation({
    ...putApiSettingsCompetitionsTravelTemplateMutation(),
    onSuccess: (saved) => {
      queryClient.setQueryData(getApiSettingsCompetitionsQueryKey(), saved);
      setNotice('Modelo enviado.');
    },
    onError: (error) => setProblem(messageForError(error, API_CODES, UPLOAD_ERROR)),
  });
  const template = settings.travelTemplate;

  function choose(event: ChangeEvent<HTMLInputElement>) {
    const input = event.currentTarget;
    const file = input.files?.[0];
    // Cleared so choosing the same file again (after a refusal) still fires `change`.
    input.value = '';
    setProblem(null);
    setNotice(null);
    if (!file) return;
    if (!isPdf(file) || file.size > MAX_TEMPLATE_BYTES) {
      setProblem(BAD_FILE);
      return;
    }
    upload.mutate({ body: { file } });
  }

  return (
    <section aria-labelledby="template-title" className="flex flex-col gap-3">
      <h2 id="template-title" className="text-lg font-semibold">
        Modelo de autorização de viagem
      </h2>
      <p className="text-sm text-muted-foreground">
        É o modelo que as famílias baixam quando o evento não tem um modelo próprio. Revise o texto
        com o cliente antes de enviar.
      </p>
      {template ? (
        <>
          <p className="break-words">
            Modelo atual: {template.name} (enviado em {formatDateTime(template.uploadedAt)})
          </p>
          <a
            href={templateUrl()}
            target="_blank"
            rel="noreferrer"
            className="flex min-h-11 items-center self-start text-sm font-medium text-primary underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            Ver modelo atual
          </a>
        </>
      ) : (
        <p className="text-muted-foreground">Nenhum modelo enviado.</p>
      )}
      <label className="inline-flex min-h-11 w-full cursor-pointer items-center justify-center rounded-md border border-border bg-background px-4 text-sm font-medium hover:bg-muted focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-primary sm:w-auto sm:self-start">
        <input
          type="file"
          accept="application/pdf,.pdf"
          className="sr-only"
          disabled={upload.isPending}
          onChange={choose}
        />
        {upload.isPending ? 'Enviando…' : template ? 'Trocar modelo (PDF)' : 'Enviar modelo (PDF)'}
      </label>
      {problem && <FormError>{problem}</FormError>}
      {notice && <StatusNote>{notice}</StatusNote>}
    </section>
  );
}

/**
 * Configurações → "Competições" (M7-D31): the club's CBAt code and acronym and the default travel
 * authorization template. Management and admin; the API checks every request.
 */
export function CompetitionSettingsPage() {
  const { actor, status } = useCurrentActor();
  const allowed = actor !== null && can(actor, 'settings.readCompetitions');
  const query = useQuery({
    ...getApiSettingsCompetitionsOptions(),
    enabled: allowed,
    retry: false,
    refetchOnMount: 'always',
  });

  let body;
  if (status === 'loading') body = <LoadingNote />;
  else if (!allowed) body = <p>{NO_ACCESS}</p>;
  else if (query.data === undefined) {
    body = query.isError ? (
      <RetryNote message={LOAD_ERROR} onRetry={() => void query.refetch()} />
    ) : (
      <LoadingNote />
    );
  } else {
    body = (
      <>
        <ClubForm settings={query.data} />
        <TemplateSection settings={query.data} />
      </>
    );
  }

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-6">
      <Link
        to="/configuracoes"
        className="flex min-h-11 items-center gap-2 self-start text-sm font-medium text-primary underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
      >
        <ArrowLeft aria-hidden="true" className="size-4" />
        Configurações
      </Link>
      <h1 className="text-2xl font-semibold">{TITLE}</h1>
      {body}
    </div>
  );
}

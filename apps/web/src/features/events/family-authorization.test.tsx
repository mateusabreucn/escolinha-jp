import type {
  CurrentUserWithContexts,
  TravelAuthorizationSummary,
  TravelAuthorizationVersion,
} from '@escolinha/api-client';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  EVENT_ID,
  PARTICIPATION_ID,
  familyView,
  ownAthlete,
} from '@/features/my-area/agenda-fixtures';
import { derivedUser, maria, mockAthletes, pedro } from '@/features/my-area/test-fixtures';
import { useFixedWeek } from '@/features/trainings/assignment-fixtures';
import { errorBody, mockSession } from '@/test/api-mocks';
import { server } from '@/test/msw-server';
import { useNativeMultipart } from '@/test/native-multipart';
import { inToasts, renderRoutes } from '@/test/render-routes';
import { summary, version } from './participant-fixtures';
import { coachView, mockCategories } from './test-fixtures';

useFixedWeek();
useNativeMultipart();

beforeEach(() => {
  mockAthletes([maria, pedro]);
  mockCategories();
});

const PATH = `/eventos/${EVENT_ID}`;
const SEND = 'Enviar autorização assinada';

function mockPage(
  user: CurrentUserWithContexts = derivedUser([{ ...maria, relation: 'guardian' }]),
  event: object = familyView({ requiresTravelAuthorization: true, templateAvailable: true }),
) {
  mockSession(user);
  server.use(http.get('*/api/events/:id', () => HttpResponse.json(event)));
}

function mockSummary(current: () => Partial<TravelAuthorizationSummary>) {
  const asked: string[] = [];
  server.use(
    http.get('*/api/participations/:id/travel-authorizations', ({ request, params }) => {
      asked.push(request.url);
      const { versions = [], ...rest } = current();
      return HttpResponse.json({
        ...summary(versions),
        participationId: params.id,
        canUpload: true,
        ...rest,
      });
    }),
  );
  return asked;
}

function mockUpload(
  answer: () => Response = () => HttpResponse.json(version({ version: 1 }), { status: 201 }),
) {
  const uploads: { participation: unknown; name: string | undefined }[] = [];
  server.use(
    http.post('*/api/participations/:id/travel-authorizations', async ({ request, params }) => {
      const file = (await request.formData()).get('file') as File | null;
      uploads.push({ participation: params.id, name: file?.name });
      return answer();
    }),
  );
  return uploads;
}

const pdf = (name = 'termo.pdf', size = 10) =>
  new File([new Uint8Array(size)], name, { type: 'application/pdf' });

const section = async () =>
  within(await screen.findByRole('group', { name: 'Maria Souza' })).findByRole('region', {
    name: 'Autorização de viagem',
  });

describe('travel authorization on the family event page', () => {
  it('offers the template and sends the signed term, then shows it', async () => {
    mockPage();
    let versions: TravelAuthorizationVersion[] = [];
    mockSummary(() => ({ versions, canUpload: versions.length === 0 }));
    const uploads = mockUpload(() => {
      versions = [version({ version: 1, originalName: 'termo.pdf' })];
      return HttpResponse.json(versions[0], { status: 201 });
    });
    renderRoutes(PATH);

    const area = await section();
    expect(area).toHaveTextContent('Situação: Não enviada');
    expect(screen.getByRole('link', { name: /Baixar modelo de autorização/ })).toBeVisible();
    const input = within(area).getByLabelText(SEND);
    expect(input).toHaveAttribute('accept', 'application/pdf,image/jpeg,image/png');
    expect(input).toHaveAccessibleDescription(/10 MB/);

    await userEvent.upload(input, pdf());

    expect(await inToasts().findByRole('status')).toHaveTextContent('Autorização enviada.');
    expect(uploads).toEqual([{ participation: PARTICIPATION_ID, name: 'termo.pdf' }]);
    expect(
      await within(area).findByRole('link', { name: /Abrir arquivo da versão 1/ }),
    ).toBeVisible();
    expect(area).toHaveTextContent('Situação: Aguardando análise');
    expect(within(area).queryByLabelText(SEND)).toBeNull();
  });

  it('shows a loading note while the authorization loads, then the section replaces it', async () => {
    mockPage();
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    server.use(
      http.get('*/api/participations/:id/travel-authorizations', async ({ params }) => {
        await gate;
        return HttpResponse.json({
          ...summary([]),
          participationId: params.id,
          canUpload: true,
        });
      }),
    );
    renderRoutes(PATH);

    const athlete = await screen.findByRole('group', { name: 'Maria Souza' });
    expect(await within(athlete).findByRole('status')).toHaveTextContent('Carregando…');
    expect(within(athlete).queryByRole('region', { name: 'Autorização de viagem' })).toBeNull();

    release();

    expect(
      await within(athlete).findByRole('region', { name: 'Autorização de viagem' }),
    ).toBeVisible();
    expect(within(athlete).queryByText('Carregando…')).toBeNull();
  });

  it('shows the version history, the review note and "Atrasada"', async () => {
    mockPage();
    mockSummary(() => ({
      overdue: true,
      versions: [
        version({ status: 'resubmit_requested', reviewNote: 'Falta a assinatura.' }),
        version({ id: 'd0000000-0000-4000-8000-000000000001', version: 1 }),
      ],
    }));
    renderRoutes(PATH);

    const area = await section();
    expect(area).toHaveTextContent('Situação: Reenvio solicitado · Atrasada');
    const versions = within(area).getByRole('list', { name: 'Versões' });
    expect(within(versions).getAllByRole('listitem')).toHaveLength(2);
    expect(versions).toHaveTextContent('Recado: Falta a assinatura.');
    expect(within(area).getByLabelText(SEND)).toBeInTheDocument();
  });

  it("hides the upload from the athlete's own login, who still sees the history", async () => {
    mockPage(derivedUser([maria]));
    mockSummary(() => ({
      canUpload: false,
      versions: [version({ status: 'resubmit_requested', reviewNote: 'x' })],
    }));
    renderRoutes(PATH);

    const area = await section();
    expect(within(area).getByRole('list', { name: 'Versões' })).toBeVisible();
    expect(within(area).queryByLabelText(SEND)).toBeNull();
  });

  it('shows nothing of it to a coach who is not family', async () => {
    mockPage(
      { ...derivedUser([]), roles: ['coach'], coachId: 'coach-1' },
      coachView({ requiresTravelAuthorization: true }),
    );
    const asked = mockSummary(() => ({}));
    renderRoutes(PATH);
    await screen.findByRole('tab', { name: 'Participantes' });
    expect(screen.queryByRole('region', { name: 'Autorização de viagem' })).toBeNull();
    expect(screen.queryByLabelText(SEND)).toBeNull();
    expect(asked).toEqual([]);
  });

  it('asks nothing when the event needs no authorization', async () => {
    mockPage(undefined, familyView());
    const asked = mockSummary(() => ({}));
    renderRoutes(PATH);
    await screen.findByRole('group', { name: 'Maria Souza' });
    expect(screen.queryByRole('region', { name: 'Autorização de viagem' })).toBeNull();
    expect(asked).toEqual([]);
  });

  it('shows nothing for an athlete who does not need one', async () => {
    mockPage(
      undefined,
      familyView({
        requiresTravelAuthorization: true,
        athletes: [ownAthlete()],
      }),
    );
    const asked = mockSummary(() => ({ required: false, canUpload: false }));
    renderRoutes(PATH);
    await screen.findByRole('group', { name: 'Maria Souza' });
    await waitFor(() => expect(asked).toHaveLength(1));
    await waitFor(() =>
      expect(screen.queryByRole('region', { name: 'Autorização de viagem' })).toBeNull(),
    );
  });

  it('refuses a file over 10 MB before sending it', async () => {
    mockPage();
    mockSummary(() => ({}));
    const uploads = mockUpload();
    renderRoutes(PATH);
    const area = await section();
    await userEvent.upload(within(area).getByLabelText(SEND), pdf('g.pdf', 10 * 1024 * 1024 + 1));
    expect(within(area).getByRole('alert')).toHaveTextContent('O arquivo passa de 10 MB.');
    expect(uploads).toEqual([]);
  });

  it('keeps the refusal on screen and reads the state again', async () => {
    mockPage();
    const asked = mockSummary(() => ({ canUpload: asked.length < 2 }));
    mockUpload(() =>
      HttpResponse.json(
        errorBody('travel_authorization_under_review', 'A autorização ainda está em análise.'),
        { status: 409 },
      ),
    );
    renderRoutes(PATH);
    const area = await section();
    await userEvent.upload(within(area).getByLabelText(SEND), pdf());
    await waitFor(() => expect(within(area).queryByLabelText(SEND)).toBeNull());
    expect(await inToasts().findByRole('alert')).toHaveTextContent(
      'A autorização ainda está em análise.',
    );
  });
});

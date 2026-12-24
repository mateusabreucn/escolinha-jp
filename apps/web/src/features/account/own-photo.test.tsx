import type { CurrentUser } from '@escolinha/api-client';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { chooseSignOut, findAccountButton } from '@/test/account-menu';
import { adminUser, coachUser, errorBody } from '@/test/api-mocks';
import { deferred } from '@/test/deferred';
import { fakeBrowserImage, restoreBrowserImage } from '@/test/fake-browser-image';
import { server } from '@/test/msw-server';
import { useNativeMultipart } from '@/test/native-multipart';
import { inToasts, renderRoutes } from '@/test/render-routes';

useNativeMultipart();

const athleteUser: CurrentUser = {
  ...coachUser,
  id: 'user-athlete',
  personId: 'person-athlete',
  fullName: 'Júlia Ramos Teixeira',
  roles: [],
  derived: { athleteIds: ['athlete-1'], guardianOfAthleteIds: [] },
};

beforeEach(() => {
  fakeBrowserImage({ width: 4000, height: 3000 });
  server.use(http.get('*/api/auth/sessions', () => HttpResponse.json({ sessions: [] })));
});
afterEach(restoreBrowserImage);

/** The API of one person's own photo: `/auth/me` says what the last PUT or DELETE left. */
function mockAccount(user: CurrentUser, hasPhoto: boolean) {
  const state = { user: user as CurrentUser | null, hasPhoto, uploads: [] as File[], removals: 0 };
  server.use(
    http.get('*/api/auth/me', () =>
      state.user
        ? HttpResponse.json({ ...state.user, hasPhoto: state.hasPhoto })
        : HttpResponse.json(errorBody('unauthorized', 'Entre para continuar.'), { status: 401 }),
    ),
    http.put('*/api/me/photo', async ({ request }) => {
      const file = (await request.formData()).get('photo');
      if (file instanceof File) state.uploads.push(file);
      state.hasPhoto = true;
      return new HttpResponse(null, { status: 204 });
    }),
    http.delete('*/api/me/photo', () => {
      state.removals += 1;
      state.hasPhoto = false;
      return new HttpResponse(null, { status: 204 });
    }),
  );
  return state;
}

const picture = (size = 1200) =>
  new File([new Uint8Array(size)], 'foto.jpg', { type: 'image/jpeg' });

const section = () => screen.findByRole('region', { name: 'Seus dados' });
const sectionPhoto = () => screen.queryByRole('img', { name: 'Sua foto' });
const headerPhoto = () => screen.getByRole('banner').querySelector('img[src*="/photo"]');
const removeButton = () => screen.queryByRole('button', { name: 'Remover foto' });

async function openRemoval(events: ReturnType<typeof userEvent.setup>) {
  await events.click(await screen.findByRole('button', { name: 'Remover foto' }));
  return screen.findByRole('alertdialog', { name: 'Remover sua foto?' });
}

describe('own photo in "Minha conta"', () => {
  it('without a photo: the initials, the name and only "Enviar foto"', async () => {
    mockAccount(adminUser, false);
    renderRoutes('/minha-conta');
    const data = within(await section());
    expect(data.getByText('AA')).toBeVisible();
    expect(data.getByText('Ana Administradora')).toBeVisible();
    expect(data.getByLabelText('Enviar foto')).toBeEnabled();
    expect(data.queryByLabelText('Trocar foto')).not.toBeInTheDocument();
    expect(removeButton()).not.toBeInTheDocument();
    expect(sectionPhoto()).not.toBeInTheDocument();
  });

  it('with a photo: the photo, "Trocar foto" and "Remover foto"', async () => {
    mockAccount(adminUser, true);
    renderRoutes('/minha-conta');
    const data = within(await section());
    expect(data.getByRole('img', { name: 'Sua foto' }).getAttribute('src')).toContain(
      '/api/me/photo?v=',
    );
    expect(data.getByLabelText('Trocar foto')).toBeEnabled();
    expect(data.queryByLabelText('Enviar foto')).not.toBeInTheDocument();
    expect(removeButton()).toBeVisible();
  });

  it('shows the initials when the photo does not load', async () => {
    mockAccount(adminUser, true);
    renderRoutes('/minha-conta');
    fireEvent.error(await screen.findByRole('img', { name: 'Sua foto' }));
    expect(sectionPhoto()).not.toBeInTheDocument();
    expect(within(await section()).getByText('AA')).toBeVisible();
  });

  it('offers the camera on a phone: any image, and no forced capture', async () => {
    mockAccount(adminUser, false);
    renderRoutes('/minha-conta');
    const input = await screen.findByLabelText('Enviar foto');
    expect(input).toHaveAttribute('type', 'file');
    expect(input).toHaveAttribute('accept', 'image/*');
    expect(input).not.toHaveAttribute('capture');
  });

  it('sends the shrunk picture; the page and the header show it at once', async () => {
    const account = mockAccount(adminUser, false);
    renderRoutes('/minha-conta');
    const input = await screen.findByLabelText('Enviar foto');
    expect(headerPhoto()).toBeNull();

    await userEvent.setup().upload(input, picture(4_000_000));

    expect(await inToasts().findByText('Foto atualizada.')).toBeVisible();
    expect(account.uploads).toHaveLength(1);
    expect(account.uploads[0]).toMatchObject({ type: 'image/webp', size: 40_000 });
    expect(sectionPhoto()).toBeVisible();
    expect(headerPhoto()?.getAttribute('src')).toBe(sectionPhoto()?.getAttribute('src'));
    expect(screen.getByLabelText('Trocar foto')).toBeEnabled();
  });

  it('a replaced photo has another address, so the browser does not show the old one', async () => {
    mockAccount(adminUser, true);
    renderRoutes('/minha-conta');
    const before = (await screen.findByRole('img', { name: 'Sua foto' })).getAttribute('src');

    await userEvent.setup().upload(screen.getByLabelText('Trocar foto'), picture());

    await waitFor(() => expect(sectionPhoto()?.getAttribute('src')).not.toBe(before));
    expect(headerPhoto()?.getAttribute('src')).toBe(sectionPhoto()?.getAttribute('src'));
  });

  it('says it is sending and takes no second file, then gives the focus back', async () => {
    mockAccount(adminUser, false);
    const hold = deferred();
    server.use(
      http.put('*/api/me/photo', async () => {
        await hold.promise;
        return new HttpResponse(null, { status: 204 });
      }),
    );
    renderRoutes('/minha-conta');
    await userEvent.setup().upload(await screen.findByLabelText('Enviar foto'), picture());

    expect(await screen.findByLabelText('Enviando…')).toBeDisabled();
    hold.release();
    await waitFor(() => expect(screen.getByLabelText(/^(Enviar|Trocar) foto$/)).toBeEnabled());
    await waitFor(() => expect(screen.getByLabelText(/^(Enviar|Trocar) foto$/)).toHaveFocus());
  });

  it.each([
    ['file_too_large', 400, 'A foto passa de 5 MB.'],
    ['file_type_not_allowed', 400, 'Envie uma foto em JPEG, PNG ou WEBP.'],
    ['invalid_photo', 400, 'Envie uma foto por vez.'],
    ['rate_limited', 429, 'Muitos envios agora. Tente em instantes.'],
  ])('shows the reason of a refusal (%s) and keeps what was there', async (code, status, text) => {
    mockAccount(adminUser, false);
    server.use(
      http.put('*/api/me/photo', () => HttpResponse.json(errorBody(code, text), { status })),
    );
    renderRoutes('/minha-conta');
    await userEvent.setup().upload(await screen.findByLabelText('Enviar foto'), picture());

    expect(await inToasts().findByRole('alert')).toHaveTextContent(text);
    expect(screen.getByLabelText('Enviar foto')).toBeEnabled();
    expect(sectionPhoto()).not.toBeInTheDocument();
    expect(headerPhoto()).toBeNull();
  });

  it('does not send what the browser cannot read, nor what is over 5 MB once shrunk', async () => {
    const account = mockAccount(adminUser, false);
    const events = userEvent.setup();
    renderRoutes('/minha-conta');
    const input = await screen.findByLabelText('Enviar foto');

    fakeBrowserImage({ width: 1, height: 1, unreadable: true });
    await events.upload(input, picture());
    expect(
      await inToasts().findByText('Não foi possível ler a imagem. Escolha outra foto.'),
    ).toBeVisible();

    fakeBrowserImage({ width: 4000, height: 3000, bytes: 5 * 1024 * 1024 + 1 });
    await events.upload(screen.getByLabelText('Enviar foto'), picture());
    expect(
      await inToasts().findByText('A foto passa de 5 MB. Escolha uma imagem menor.'),
    ).toBeVisible();
    expect(account.uploads).toEqual([]);
  });

  describe('removing', () => {
    it('asks first; "Cancelar" changes nothing', async () => {
      const account = mockAccount(adminUser, true);
      const events = userEvent.setup();
      renderRoutes('/minha-conta');
      const dialog = await openRemoval(events);
      await events.click(within(dialog).getByRole('button', { name: 'Cancelar' }));

      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
      expect(account.removals).toBe(0);
      expect(sectionPhoto()).toBeVisible();
      expect(removeButton()).toHaveFocus();
    });

    it('goes back to the initials here and in the header; the focus goes to "Enviar foto"', async () => {
      const account = mockAccount(adminUser, true);
      const events = userEvent.setup();
      renderRoutes('/minha-conta');
      const dialog = await openRemoval(events);
      expect(headerPhoto()).not.toBeNull();
      await events.click(within(dialog).getByRole('button', { name: 'Remover' }));

      expect(await inToasts().findByText('Foto removida.')).toBeVisible();
      expect(account.removals).toBe(1);
      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
      expect(sectionPhoto()).not.toBeInTheDocument();
      expect(headerPhoto()).toBeNull();
      expect(within(await findAccountButton()).getByText('AA')).toBeInTheDocument();
      expect(screen.getByLabelText('Enviar foto')).toHaveFocus();
    });

    it('says when it fails, in the question itself, and the photo stays', async () => {
      mockAccount(adminUser, true);
      server.use(
        http.delete('*/api/me/photo', () =>
          HttpResponse.json(errorBody('internal', 'boom'), { status: 500 }),
        ),
      );
      const events = userEvent.setup();
      renderRoutes('/minha-conta');
      const dialog = await openRemoval(events);
      await events.click(within(dialog).getByRole('button', { name: 'Remover' }));

      expect(await within(dialog).findByRole('alert')).toHaveTextContent(
        'Não foi possível remover a foto. Tente novamente.',
      );
      expect(headerPhoto()).not.toBeNull();
    });
  });

  describe('the athlete profile', () => {
    const NOTE = 'Esta foto é a mesma do seu perfil de atleta.';

    it.each([true, false])('an athlete is told it is the same photo (has one: %s)', async (has) => {
      mockAccount(athleteUser, has);
      renderRoutes('/minha-conta');
      expect(await screen.findByText(NOTE)).toBeVisible();
      expect(
        screen.getByLabelText(has ? 'Trocar foto' : 'Enviar foto'),
      ).toHaveAccessibleDescription(NOTE);
    });

    it('an athlete is told before removing it too', async () => {
      mockAccount(athleteUser, true);
      renderRoutes('/minha-conta');
      const dialog = await openRemoval(userEvent.setup());
      expect(dialog).toHaveTextContent('Ela também sai do seu perfil de atleta.');
    });

    it.each([
      ['staff', adminUser],
      [
        'a guardian',
        { ...athleteUser, derived: { athleteIds: [], guardianOfAthleteIds: ['athlete-1'] } },
      ],
    ])('says nothing of it to %s', async (_, user) => {
      mockAccount(user, true);
      renderRoutes('/minha-conta');
      const dialog = await openRemoval(userEvent.setup());
      expect(dialog).not.toHaveTextContent('perfil de atleta');
      expect(screen.queryByText(NOTE)).not.toBeInTheDocument();
    });
  });

  describe('privacy on a shared device', () => {
    it('is gone after the sign-out, and the next person gets another address', async () => {
      const account = mockAccount(adminUser, true);
      server.use(
        http.post('*/api/auth/logout', () => {
          account.user = null;
          return new HttpResponse(null, { status: 204 });
        }),
      );
      const { router } = renderRoutes('/minha-conta');
      const first = (await screen.findByRole('img', { name: 'Sua foto' })).getAttribute('src');

      await chooseSignOut(userEvent.setup());
      await waitFor(() => expect(router.state.location.pathname).toBe('/entrar'));
      expect(document.querySelector('img[src*="/photo"]')).toBeNull();

      account.user = coachUser;
      await act(() => router.navigate('/minha-conta'));
      const second = await screen.findByRole('img', { name: 'Sua foto' });
      expect(second.getAttribute('src')).not.toBe(first);
    });

    it('another person signed in from another tab gets another address too', async () => {
      const account = mockAccount(adminUser, true);
      const { queryClient } = renderRoutes('/minha-conta');
      const first = (await screen.findByRole('img', { name: 'Sua foto' })).getAttribute('src');

      account.user = coachUser;
      await act(() => queryClient.invalidateQueries());

      await screen.findByText('Caio Treinador', { selector: 'dd' });
      expect(sectionPhoto()?.getAttribute('src')).not.toBe(first);
    });

    it('nothing of it is written to the browser storage', async () => {
      mockAccount(adminUser, false);
      renderRoutes('/minha-conta');
      await userEvent.setup().upload(await screen.findByLabelText('Enviar foto'), picture());
      expect(await inToasts().findByText('Foto atualizada.')).toBeVisible();
      expect(JSON.stringify({ ...localStorage, ...sessionStorage })).not.toMatch(/photo|foto/i);
    });
  });
});

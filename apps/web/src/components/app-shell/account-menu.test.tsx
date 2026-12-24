import type { CurrentUser } from '@escolinha/api-client';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it } from 'vitest';
import { queueTaps, storeOpenedRollCall } from '@/features/attendance/offline-queue';
import { ANA, TODAY, session } from '@/features/attendance/test-fixtures';
import type { PhotoUser } from '@/features/account/own-photo-state';
import { chooseSignOut, findAccountButton } from '@/test/account-menu';
import { adminUser, coachUser, mockSession } from '@/test/api-mocks';
import { server } from '@/test/msw-server';
import { renderRoutes } from '@/test/render-routes';

const athleteUser: CurrentUser = {
  ...coachUser,
  id: 'user-athlete',
  fullName: 'Júlia Ramos Teixeira',
  roles: [],
  derived: { athleteIds: ['athlete-1'], guardianOfAthleteIds: [] },
};

/** `/minha-conta` renders for everyone, whatever their role. */
async function openMenu(user: PhotoUser = adminUser) {
  mockSession(user);
  const events = userEvent.setup();
  const { router } = renderRoutes('/minha-conta');
  const trigger = await findAccountButton();
  await events.click(trigger);
  return { events, router, trigger, menu: await screen.findByRole('menu') };
}

beforeEach(() => mockSession(adminUser));

describe('account menu', () => {
  it('is one button in the header that names whose account it is', async () => {
    renderRoutes('/minha-conta');
    const button = await findAccountButton();
    expect(screen.getByRole('banner')).toContainElement(button);
    expect(button).toHaveAccessibleName('Conta de Ana Administradora');
    expect(button).toHaveAttribute('aria-haspopup', 'menu');
    // In px: a small text keeps the touch area, a large one leaves room for the panel's name.
    expect(button).toHaveClass('min-h-[44px]', 'min-w-[44px]', 'md:min-h-[44px]');
    // The avatar on a phone, the first name beside it from md.
    expect(within(button).getByText('AA')).toBeInTheDocument();
    expect(within(button).getByText('Ana')).toHaveClass('hidden', 'md:block');

    const header = within(screen.getByRole('banner'));
    expect(header.queryByRole('link', { name: 'Minha conta' })).not.toBeInTheDocument();
    expect(header.queryByRole('button', { name: 'Sair' })).not.toBeInTheDocument();
  });

  it('shows the avatar and the full name, then "Minha conta", then "Sair do sistema"', async () => {
    const { menu } = await openMenu();
    expect(menu).toHaveAccessibleName('Conta de Ana Administradora');
    expect(within(menu).getByText('AA')).toBeInTheDocument();
    const name = within(menu).getByText('Ana Administradora');
    const items = within(menu).getAllByRole('menuitem');
    expect(items.map((item) => item.textContent)).toEqual(['Minha conta', 'Sair do sistema']);
    expect(name.compareDocumentPosition(items[0]!)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    for (const item of items) expect(item).toHaveClass('min-h-11');
  });

  it('opens "Minha conta" and closes', async () => {
    mockSession(adminUser);
    const events = userEvent.setup();
    const { router } = renderRoutes('/nada');
    await events.click(await findAccountButton());
    await events.click(await screen.findByRole('menuitem', { name: 'Minha conta' }));
    expect(router.state.location.pathname).toBe('/minha-conta');
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  });

  describe('keyboard', () => {
    it('opens with Enter, walks with the arrows and gives the focus back on Escape', async () => {
      const events = userEvent.setup();
      renderRoutes('/minha-conta');
      const trigger = await findAccountButton();
      trigger.focus();
      await events.keyboard('{Enter}');
      const account = await screen.findByRole('menuitem', { name: 'Minha conta' });
      const leave = screen.getByRole('menuitem', { name: 'Sair do sistema' });
      await waitFor(() => expect(account).toHaveFocus());
      await events.keyboard('{ArrowDown}');
      expect(leave).toHaveFocus();
      await events.keyboard('{ArrowUp}');
      expect(account).toHaveFocus();
      await events.keyboard('{Escape}');
      expect(screen.queryByRole('menu')).not.toBeInTheDocument();
      await waitFor(() => expect(trigger).toHaveFocus());
    });

    it('chooses with Enter', async () => {
      const events = userEvent.setup();
      const { router } = renderRoutes('/nada');
      (await findAccountButton()).focus();
      await events.keyboard('{Enter}');
      await waitFor(() =>
        expect(screen.getByRole('menuitem', { name: 'Minha conta' })).toHaveFocus(),
      );
      await events.keyboard('{Enter}');
      await waitFor(() => expect(router.state.location.pathname).toBe('/minha-conta'));
    });
  });

  describe('avatar', () => {
    const photos = () => [...document.querySelectorAll('img[src*="/photo"][alt=""]')];

    it.each([
      ['staff', { ...adminUser, hasPhoto: true }],
      ['an athlete', { ...athleteUser, hasPhoto: true }],
    ])('is the own photo of %s, from the route without an id', async (_, user) => {
      const { trigger, menu } = await openMenu(user);
      for (const place of [trigger, menu]) {
        const photo = place.querySelector('img');
        expect(photo?.getAttribute('src')).toContain('/api/me/photo?v=');
        // The name is beside it: read once.
        expect(photo).toHaveAttribute('alt', '');
      }
      expect(trigger).toHaveAccessibleName(`Conta de ${user.fullName}`);
    });

    it('is the initials when the photo does not load', async () => {
      const { trigger, menu } = await openMenu({ ...athleteUser, hasPhoto: true });
      expect(photos()).toHaveLength(2);
      for (const photo of photos()) fireEvent.error(photo);
      expect(photos()).toEqual([]);
      expect(within(trigger).getByText('JT')).toBeInTheDocument();
      expect(within(menu).getByText('JT')).toBeInTheDocument();
    });

    it.each([
      ['staff', { ...adminUser, hasPhoto: false }],
      ['an athlete', { ...athleteUser, hasPhoto: false }],
      ['an answer from before the field existed', athleteUser],
      [
        'a guardian of an athlete with a photo',
        {
          ...athleteUser,
          hasPhoto: false,
          derived: { athleteIds: [], guardianOfAthleteIds: ['athlete-1'] },
        },
      ],
    ])('is the initials, and asks for no photo, for %s without one', async (_, user) => {
      await openMenu(user);
      expect(photos()).toEqual([]);
    });
  });

  describe('"Sair do sistema"', () => {
    function countLogouts() {
      const calls = { count: 0 };
      server.use(
        http.post('*/api/auth/logout', () => {
          calls.count += 1;
          return new HttpResponse(null, { status: 204 });
        }),
      );
      return calls;
    }

    it('signs out at once when there is no unsaved work', async () => {
      const calls = countLogouts();
      const { router } = renderRoutes('/minha-conta');
      await chooseSignOut(userEvent.setup());
      await waitFor(() => expect(router.state.location.pathname).toBe('/entrar'));
      expect(calls.count).toBe(1);
      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    });

    it('asks first with marks still to send, holds the focus, and gives it back on "Cancelar"', async () => {
      const calls = countLogouts();
      const header = { title: 'Velocidade', targetName: 'Sub-14', date: TODAY, startTime: '08:00' };
      await storeOpenedRollCall(
        adminUser.id,
        session(),
        { ...header, endTime: null, locationName: null },
        0,
      );
      await queueTaps(adminUser.id, session().id, [
        { athleteId: ANA, fullName: 'Ana Lima', status: 'present' },
      ]);
      const events = userEvent.setup();
      renderRoutes('/minha-conta');
      await screen.findByText('1 marcação aguardando internet');

      await chooseSignOut(events);
      const dialog = await screen.findByRole('alertdialog', {
        name: 'Sair com marcações pendentes?',
      });
      const cancel = within(dialog).getByRole('button', { name: 'Cancelar' });
      expect(cancel).toHaveFocus();
      await events.click(cancel);
      expect(calls.count).toBe(0);
      expect(await findAccountButton()).toHaveFocus();
    });
  });
});

import { screen } from '@testing-library/react';
import type userEvent from '@testing-library/user-event';

/** The header's account button, once the session answered. */
export const findAccountButton = () => screen.findByRole('button', { name: /^Conta de / });
export const queryAccountButton = () => screen.queryByRole('button', { name: /^Conta/ });

/** "Sair do sistema", from the account menu in the header. */
export async function chooseSignOut(user: Pick<typeof userEvent, 'click'>) {
  await user.click(await findAccountButton());
  await user.click(await screen.findByRole('menuitem', { name: 'Sair do sistema' }));
}

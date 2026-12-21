import { panelPairs } from '@escolinha/design-tokens/panel-pairs';
import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import '@/test/date-field';
import { DateField } from './date-field';
import { Dialog } from './dialog';
import { Label } from './label';

type Props = Partial<React.ComponentProps<typeof DateField>>;

/** A controlled field, as the call sites use it; `spy` sees every value the form would receive. */
function Controlled({
  initial = '',
  spy,
  ...props
}: Props & { initial?: string; spy?: (value: string) => void }) {
  const [value, setValue] = useState(initial);
  return (
    <>
      <Label htmlFor="nasc">Data de nascimento</Label>
      <DateField
        id="nasc"
        value={value}
        onChange={(event) => {
          setValue(event.target.value);
          spy?.(event.target.value);
        }}
        {...props}
      />
    </>
  );
}

const field = () => screen.getByRole('textbox', { name: 'Data de nascimento' });
const opener = () => screen.getByRole('button', { name: 'Abrir calendário' });
/** Waits for the open calendar, whose code loads on first use. */
async function calendar() {
  const popup = await screen.findByRole('dialog', { name: 'Calendário' });
  await within(popup).findByRole('grid');
  return popup;
}
/** The day button of `1 de março de 2010` (not the 21st: the label starts with the weekday, or `hoje`). */
const day = (text: string) =>
  screen.getByRole('button', { name: new RegExp(`(?:^|, )${text}(?:,|$)`) });

describe('DateField: the typed field', () => {
  it('is a textbox named by its label, with the dd/mm/aaaa hint and no browser date input', () => {
    render(<Controlled />);
    expect(field()).toHaveAttribute('placeholder', 'dd/mm/aaaa');
    expect(field()).not.toHaveAttribute('type', 'date');
    expect(field()).toHaveAttribute('inputmode', 'numeric');
  });

  it('shows an ISO value as dd/mm/aaaa', () => {
    render(<Controlled initial="2010-03-01" />);
    expect(field()).toHaveValue('01/03/2010');
  });

  it('applies the mask while the user types digits', async () => {
    const user = userEvent.setup();
    render(<Controlled />);
    await user.type(field(), '0103');
    expect(field()).toHaveValue('01/03');
    await user.type(field(), '2010');
    expect(field()).toHaveValue('01/03/2010');
  });

  it('hands over a valid typed date as plain YYYY-MM-DD, the day exactly as typed', async () => {
    const user = userEvent.setup();
    const spy = vi.fn();
    render(<Controlled spy={spy} />);
    await user.type(field(), '01032010');
    expect(spy).toHaveBeenLastCalledWith('2010-03-01');
  });

  it('hands over an empty value until the date is complete', async () => {
    const user = userEvent.setup();
    const spy = vi.fn();
    render(<Controlled spy={spy} />);
    await user.type(field(), '0103201');
    expect(spy).not.toHaveBeenCalledWith(expect.stringMatching(/\d/));
    await user.type(field(), '0');
    expect(spy).toHaveBeenLastCalledWith('2010-03-01');
    await user.keyboard('{Backspace}');
    expect(spy).toHaveBeenLastCalledWith('');
  });

  it('refuses a date that does not exist, with the pt-BR error, and hands over nothing', async () => {
    const user = userEvent.setup();
    const spy = vi.fn();
    render(<Controlled spy={spy} />);
    await user.type(field(), '31022020');
    expect(screen.getByText('Data inválida. Use dd/mm/aaaa.')).toBeInTheDocument();
    expect(field()).toHaveAttribute('aria-invalid', 'true');
    expect(field()).toHaveAccessibleDescription('Data inválida. Use dd/mm/aaaa.');
    expect(spy).not.toHaveBeenCalledWith(expect.stringMatching(/\d/));
  });

  it('refuses an unfinished date once the field loses focus', async () => {
    const user = userEvent.setup();
    render(<Controlled />);
    await user.type(field(), '0103');
    expect(screen.queryByText('Data inválida. Use dd/mm/aaaa.')).not.toBeInTheDocument();
    await user.tab();
    expect(screen.getByText('Data inválida. Use dd/mm/aaaa.')).toBeInTheDocument();
  });

  it('clears the error as soon as the text is fixed', async () => {
    const user = userEvent.setup();
    render(<Controlled />);
    await user.type(field(), '31022020');
    await user.clear(field());
    await user.type(field(), '29022020');
    expect(screen.queryByText('Data inválida. Use dd/mm/aaaa.')).not.toBeInTheDocument();
  });

  it('keeps the error text out of the way of a call site that has its own aria-describedby', async () => {
    const user = userEvent.setup();
    render(
      <>
        <p id="dica">Dica do formulário</p>
        <Controlled aria-describedby="dica" />
      </>,
    );
    await user.type(field(), '31022020');
    expect(field()).toHaveAccessibleDescription(
      'Dica do formulário Data inválida. Use dd/mm/aaaa.',
    );
  });

  it('follows the value of the form when it changes from outside (reset, setValue)', () => {
    const { rerender } = render(<DateField id="d" aria-label="Data" value="2010-03-01" />);
    expect(screen.getByRole('textbox', { name: 'Data' })).toHaveValue('01/03/2010');
    rerender(<DateField id="d" aria-label="Data" value="1999-12-31" />);
    expect(screen.getByRole('textbox', { name: 'Data' })).toHaveValue('31/12/1999');
    rerender(<DateField id="d" aria-label="Data" value="" />);
    expect(screen.getByRole('textbox', { name: 'Data' })).toHaveValue('');
  });

  it('accepts a pasted ISO date', () => {
    const spy = vi.fn();
    render(<Controlled spy={spy} />);
    fireEvent.change(field(), { target: { value: '2010-03-01' } });
    expect(field()).toHaveValue('01/03/2010');
    expect(spy).toHaveBeenLastCalledWith('2010-03-01');
  });

  it('passes the name and id on the event, as a change event of a native field would', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<DateField id="inicio" name="startDate" aria-label="Início" onChange={onChange} />);
    await user.type(screen.getByRole('textbox', { name: 'Início' }), '01032010');
    const event = onChange.mock.lastCall?.[0] as {
      target: { value: string; name: string; id: string };
    };
    expect(event.target).toMatchObject({ value: '2010-03-01', name: 'startDate', id: 'inicio' });
  });
});

describe('DateField: in a native form', () => {
  it('submits the ISO date under its name, for a controlled and an uncontrolled field', async () => {
    const user = userEvent.setup();
    let sent: FormData | undefined;
    render(
      <form
        onSubmit={(event) => {
          event.preventDefault();
          sent = new FormData(event.currentTarget);
        }}
      >
        <DateField name="born" aria-label="Nascimento" defaultValue="2010-03-01" />
        <DateField name="joined" aria-label="Entrada" />
        <button type="submit">Enviar</button>
      </form>,
    );
    await user.type(screen.getByRole('textbox', { name: 'Entrada' }), '15112024');
    await user.click(screen.getByRole('button', { name: 'Enviar' }));
    expect(sent?.get('born')).toBe('2010-03-01');
    expect(sent?.get('joined')).toBe('2024-11-15');
    expect(screen.getByRole('textbox', { name: 'Nascimento' })).toHaveValue('01/03/2010');
  });

  it('does not submit the calendar button', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn((event: React.FormEvent) => event.preventDefault());
    render(
      <form onSubmit={onSubmit}>
        <DateField aria-label="Data" />
      </form>,
    );
    await user.click(screen.getByRole('button', { name: 'Abrir calendário' }));
    expect(onSubmit).not.toHaveBeenCalled();
  });
});

describe('DateField: the calendar', () => {
  it('opens from the icon button, in pt-BR, with the week starting on Sunday', async () => {
    const user = userEvent.setup();
    render(<Controlled initial="2010-03-01" />);
    expect(opener()).toHaveAttribute('aria-expanded', 'false');
    await user.click(opener());
    const popup = await calendar();
    expect(opener()).toHaveAttribute('aria-expanded', 'true');
    const grid = within(popup).getByRole('grid', { name: 'março de 2010' });
    const heads = [...grid.querySelectorAll('th')].map((head) => head.textContent);
    expect(heads).toEqual(['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb']);
  });

  it('picks a day, closes, shows it in the field and hands over YYYY-MM-DD', async () => {
    const user = userEvent.setup();
    const spy = vi.fn();
    render(<Controlled initial="2010-03-01" spy={spy} />);
    await user.click(opener());
    await calendar();
    await user.click(day('15 de março de 2010'));
    expect(spy).toHaveBeenLastCalledWith('2010-03-15');
    expect(field()).toHaveValue('15/03/2010');
    expect(screen.queryByRole('dialog', { name: 'Calendário' })).not.toBeInTheDocument();
    expect(opener()).toHaveFocus();
  });

  it('stores the first of the month as picked, with no off-by-one (2010-03-01)', async () => {
    const user = userEvent.setup();
    const spy = vi.fn();
    render(<Controlled initial="2010-03-15" spy={spy} />);
    await user.click(opener());
    await calendar();
    await user.click(day('1 de março de 2010'));
    expect(spy).toHaveBeenLastCalledWith('2010-03-01');
  });

  it('marks the chosen day as selected and opens on its month', async () => {
    const user = userEvent.setup();
    render(<Controlled initial="2010-03-01" />);
    await user.click(opener());
    await calendar();
    expect(day('1 de março de 2010').closest('td')).toHaveAttribute('aria-selected', 'true');
    expect(day('2 de março de 2010').closest('td')).not.toHaveAttribute('aria-selected', 'true');
  });

  it('marks today', async () => {
    const user = userEvent.setup();
    render(<Controlled />);
    await user.click(opener());
    await calendar();
    expect(screen.getByRole('button', { name: /hoje/i })).toBeInTheDocument();
  });

  it('goes to the previous and the next month', async () => {
    const user = userEvent.setup();
    render(<Controlled initial="2010-03-01" />);
    await user.click(opener());
    await calendar();
    await user.click(screen.getByRole('button', { name: 'Mês seguinte' }));
    expect(screen.getByRole('grid', { name: 'abril de 2010' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Mês anterior' }));
    await user.click(screen.getByRole('button', { name: 'Mês anterior' }));
    expect(screen.getByRole('grid', { name: 'fevereiro de 2010' })).toBeInTheDocument();
  });

  it('jumps to another year from a list of years, keeping the month', async () => {
    const user = userEvent.setup();
    render(<Controlled initial="2010-03-01" />);
    await user.click(opener());
    await calendar();
    await user.click(screen.getByRole('button', { name: 'Escolher o ano, 2010' }));
    expect(screen.queryByRole('grid')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '1995' }));
    expect(screen.getByRole('grid', { name: 'março de 1995' })).toBeInTheDocument();
    await user.click(day('20 de março de 1995'));
    expect(field()).toHaveValue('20/03/1995');
  });

  it('lists the years from 1900 to ten years ahead when there are no limits', async () => {
    const user = userEvent.setup();
    render(<Controlled initial="2010-03-01" />);
    await user.click(opener());
    await calendar();
    await user.click(screen.getByRole('button', { name: 'Escolher o ano, 2010' }));
    expect(screen.getByRole('button', { name: '1900' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '1899' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: '2010' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('disables the days outside min and max and cannot pick them', async () => {
    const user = userEvent.setup();
    const spy = vi.fn();
    render(<Controlled initial="2024-05-15" min="2024-05-10" max="2024-05-20" spy={spy} />);
    await user.click(opener());
    await calendar();
    expect(day('9 de maio de 2024')).toBeDisabled();
    expect(day('21 de maio de 2024')).toBeDisabled();
    expect(day('10 de maio de 2024')).toBeEnabled();
    expect(day('20 de maio de 2024')).toBeEnabled();
    await user.click(day('21 de maio de 2024'));
    expect(spy).not.toHaveBeenCalled();
  });

  it('does not go past the months that min and max allow', async () => {
    const user = userEvent.setup();
    render(<Controlled initial="2024-05-15" min="2024-05-10" max="2024-05-20" />);
    await user.click(opener());
    await calendar();
    expect(screen.getByRole('button', { name: 'Mês anterior' })).toHaveAttribute(
      'aria-disabled',
      'true',
    );
    expect(screen.getByRole('button', { name: 'Mês seguinte' })).toHaveAttribute(
      'aria-disabled',
      'true',
    );
  });

  it('limits the list of years to min and max', async () => {
    const user = userEvent.setup();
    render(<Controlled initial="2024-05-15" min="2022-01-01" max="2025-12-31" />);
    await user.click(opener());
    await calendar();
    await user.click(screen.getByRole('button', { name: 'Escolher o ano, 2024' }));
    expect(screen.getByRole('button', { name: '2022' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '2021' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: '2025' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '2026' })).not.toBeInTheDocument();
  });

  it('does not open for a disabled or read-only field', () => {
    const { rerender } = render(<Controlled disabled />);
    expect(opener()).toBeDisabled();
    expect(field()).toBeDisabled();
    rerender(<Controlled readOnly />);
    expect(opener()).toBeDisabled();
    expect(field()).toHaveAttribute('readonly');
  });
});

describe('DateField: the keyboard in the calendar', () => {
  async function openOn(initial: string, spy?: (value: string) => void) {
    const user = userEvent.setup();
    render(<Controlled initial={initial} spy={spy} />);
    await user.click(opener());
    await calendar();
    return user;
  }

  it('puts the focus on the chosen day when it opens', async () => {
    await openOn('2010-03-10');
    expect(day('10 de março de 2010')).toHaveFocus();
  });

  it('moves by one day with left and right arrows and by one week with up and down', async () => {
    const user = await openOn('2010-03-10');
    await user.keyboard('{ArrowRight}');
    expect(day('11 de março de 2010')).toHaveFocus();
    await user.keyboard('{ArrowLeft}{ArrowLeft}');
    expect(day('9 de março de 2010')).toHaveFocus();
    await user.keyboard('{ArrowDown}');
    expect(day('16 de março de 2010')).toHaveFocus();
    await user.keyboard('{ArrowUp}{ArrowUp}');
    expect(day('2 de março de 2010')).toHaveFocus();
  });

  it('moves by one month with PageUp and PageDown', async () => {
    const user = await openOn('2010-03-10');
    await user.keyboard('{PageDown}');
    expect(screen.getByRole('grid', { name: 'abril de 2010' })).toBeInTheDocument();
    expect(day('10 de abril de 2010')).toHaveFocus();
    await user.keyboard('{PageUp}{PageUp}');
    expect(screen.getByRole('grid', { name: 'fevereiro de 2010' })).toBeInTheDocument();
    expect(day('10 de fevereiro de 2010')).toHaveFocus();
  });

  it('selects the focused day with Enter', async () => {
    const spy = vi.fn();
    const user = await openOn('2010-03-10', spy);
    await user.keyboard('{ArrowDown}{Enter}');
    expect(spy).toHaveBeenLastCalledWith('2010-03-17');
    expect(field()).toHaveValue('17/03/2010');
    expect(screen.queryByRole('dialog', { name: 'Calendário' })).not.toBeInTheDocument();
  });

  it('closes with Escape, changes nothing and returns the focus to the button', async () => {
    const spy = vi.fn();
    const user = await openOn('2010-03-10', spy);
    await user.keyboard('{ArrowDown}{Escape}');
    expect(screen.queryByRole('dialog', { name: 'Calendário' })).not.toBeInTheDocument();
    expect(field()).toHaveValue('10/03/2010');
    expect(spy).not.toHaveBeenCalled();
    expect(opener()).toHaveFocus();
  });
});

describe('DateField: inside a Dialog', () => {
  function InDialog({ onClose }: { onClose: () => void }) {
    return (
      <Dialog title="Novo treino" onClose={onClose}>
        <Controlled initial="2010-03-01" />
        <button type="button">Salvar</button>
      </Dialog>
    );
  }

  it('renders the calendar inside the dialog, so the modal stays one unit for screen readers', async () => {
    const user = userEvent.setup();
    render(<InDialog onClose={() => undefined} />);
    await user.click(opener());
    expect(screen.getByRole('dialog', { name: 'Novo treino' })).toContainElement(await calendar());
  });

  it('picks a day and leaves the dialog open', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(<InDialog onClose={onClose} />);
    await user.click(opener());
    await calendar();
    await user.click(day('12 de março de 2010'));
    expect(field()).toHaveValue('12/03/2010');
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog', { name: 'Novo treino' })).toBeInTheDocument();
  });

  it('closes only the calendar on the first Escape and the dialog on the second', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(<InDialog onClose={onClose} />);
    await user.click(opener());
    await calendar();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog', { name: 'Calendário' })).not.toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
    await user.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe('DateField: tokens', () => {
  it('uses the token pairs that the contrast test checks', () => {
    const names = panelPairs.map((pair) => pair.name);
    expect(names).toEqual(
      expect.arrayContaining([
        'date-day',
        'date-day-hover',
        'date-weekday',
        'date-selected',
        'date-today',
        'date-icon',
        'date-icon-hover',
      ]),
    );
  });
});

import { act, fireEvent, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MARIA, MARIA_ATHLETE, fakeChatApi, mariaUser, message } from './test-fixtures';
import { field, inChat, openChat, timelineItems } from './test-render';

/*
 * jsdom has no layout. Here every row of the timeline is 100 px and the window on it is 400 px, so
 * the scroll position can be followed as in a browser. The real browser is `chat.spec.ts`.
 */
const ROW = 100;
let VIEW = 400;
const isTimeline = (element: Element) => element.matches('[data-slot="chat-timeline"]');
const rows = (element: Element) => [...element.querySelectorAll('[data-item]')];

/** What the browser would call after a layout change; the stub in `setup.ts` never does. */
const observers = new Map<Element, () => void>();

beforeEach(() => {
  VIEW = 400;
  observers.clear();
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(private readonly onResize: () => void) {}
      observe(element: Element) {
        observers.set(element, this.onResize);
      }
      unobserve() {}
      disconnect() {}
    },
  );
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.setSystemTime(new Date('2026-12-02T18:00:00.000Z'));
  vi.spyOn(Element.prototype, 'clientHeight', 'get').mockImplementation(function (this: Element) {
    return isTimeline(this) ? VIEW : 0;
  });
  vi.spyOn(Element.prototype, 'scrollHeight', 'get').mockImplementation(function (this: Element) {
    return isTimeline(this) ? rows(this).length * ROW : 0;
  });
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    const area = this.closest('[data-slot="chat-timeline"]');
    const row = this.closest('[data-item]');
    const top = area && row ? rows(area).indexOf(row) * ROW - area.scrollTop : 0;
    return new DOMRect(0, top, 300, row ? ROW : VIEW);
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const area = () => inChat().getByRole('region', { name: 'Mensagens' });
const at = (n: number) =>
  new Date(Date.parse('2026-12-02T12:00:00.000Z') + n * 60_000).toISOString();
const messages = (count: number) =>
  Array.from({ length: count }, (_, n) => message({ body: `texto ${n + 1}.`, at: at(n) }));
const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
function scrollTo(top: number) {
  area().scrollTop = top;
  fireEvent.scroll(area());
}
/** Where a message is on the screen, from the top of the area. */
const placeOf = (text: string) => {
  const row = timelineItems().find((item) => item.textContent.includes(text));
  return row!.getBoundingClientRect().top;
};

describe('Reading position', () => {
  it('opens at the newest message', async () => {
    fakeChatApi(MARIA).add(MARIA_ATHLETE, messages(20));
    await openChat(mariaUser);
    await field();
    await waitFor(() => expect(area().scrollTop).toBeGreaterThanOrEqual(20 * ROW - VIEW));
  });

  it('loads older items near the top without moving what is being read', async () => {
    fakeChatApi(MARIA).add(MARIA_ATHLETE, messages(45));
    await openChat(mariaUser);
    await field();
    scrollTo(150);
    const before = placeOf('texto 18.');
    await waitFor(() => expect(timelineItems()).toHaveLength(45));
    expect(placeOf('texto 18.')).toBe(before);
  });

  it('offers "Novas mensagens" instead of moving, and does not mark them read', async () => {
    const api = fakeChatApi(MARIA);
    const conversation = api.add(MARIA_ATHLETE, messages(20));
    const { events } = await openChat(mariaUser);
    await field();
    await waitFor(() => expect(api.callsTo('PUT', '/read')).toHaveLength(1));
    scrollTo(500);
    conversation.items.push(message({ body: 'nova!', at: at(60) }));
    await pass(5_500);
    const button = await inChat().findByRole('button', { name: 'Novas mensagens' });
    expect(area().scrollTop).toBe(500);
    expect(api.callsTo('PUT', '/read')).toHaveLength(1);

    await events.click(button);
    fireEvent.scroll(area());
    expect(area().scrollTop).toBeGreaterThanOrEqual(21 * ROW - VIEW);
    await waitFor(() =>
      expect(inChat().queryByRole('button', { name: 'Novas mensagens' })).not.toBeInTheDocument(),
    );
    await waitFor(() => expect(api.callsTo('PUT', '/read')).toHaveLength(2));
  });

  it('stays at the end when the field or the keyboard takes part of the space', async () => {
    fakeChatApi(MARIA).add(MARIA_ATHLETE, messages(20));
    await openChat(mariaUser);
    await field();
    scrollTo(20 * ROW - VIEW);
    VIEW = 250;
    act(() => observers.get(area())?.());
    expect(area().scrollTop).toBeGreaterThanOrEqual(20 * ROW - VIEW);
  });

  it('follows new messages while at the end', async () => {
    const conversation = fakeChatApi(MARIA).add(MARIA_ATHLETE, messages(20));
    await openChat(mariaUser);
    await field();
    conversation.items.push(message({ body: 'nova!', at: at(60) }));
    await pass(5_500);
    await inChat().findByText('nova!');
    expect(area().scrollTop).toBeGreaterThanOrEqual(21 * ROW - VIEW);
    expect(inChat().queryByRole('button', { name: 'Novas mensagens' })).not.toBeInTheDocument();
  });
});

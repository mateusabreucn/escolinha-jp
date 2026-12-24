import { useEffect, useLayoutEffect, useRef } from 'react';
import { NavigationType, useLocation, useNavigationType } from 'react-router';

/*
 * The shell scrolls inside itself from `md`, so the browser neither puts the list back where it was
 * on Back nor scrolls it from a key pressed in the menu. This does both, for whichever area scrolls:
 * the page's content, the main area in a short window, or the document below `md`.
 */

const STORAGE_KEY = 'scroll-positions';
/** How long Back waits for a list that is still loading to be tall enough. */
const RESTORE_MS = 3000;

type Position = [document: number, main: number, content: number];

const contentArea = () => document.querySelector<HTMLElement>('main [data-slot="page-content"]');
const areas = () => [
  document.scrollingElement,
  document.querySelector<HTMLElement>('main'),
  contentArea(),
];
const read = () => areas().map((area) => Math.round(area?.scrollTop ?? 0)) as Position;

function write(position: Position) {
  areas().forEach((area, index) => {
    if (area) area.scrollTop = position[index]!;
  });
}

function savedPositions(): Map<string, Position> {
  try {
    const saved = sessionStorage.getItem(STORAGE_KEY);
    return new Map(saved ? (JSON.parse(saved) as [string, Position][]) : []);
  } catch {
    return new Map();
  }
}

/** A new page starts at the top; Back (and a reload) returns to the same place. */
function useScrollMemory() {
  const { key, pathname } = useLocation();
  const type = useNavigationType();
  const positions = useRef<Map<string, Position>>(null);
  positions.current ??= savedPositions();
  const currentKey = useRef(key);
  const lastPath = useRef<string>(null);
  const restoring = useRef(false);

  useEffect(() => {
    const before = history.scrollRestoration;
    history.scrollRestoration = 'manual';
    const remember = () => {
      if (!restoring.current) positions.current!.set(currentKey.current, read());
    };
    const persist = () => {
      try {
        // The last 50 pages are more than anyone goes back.
        const latest = [...positions.current!].slice(-50);
        sessionStorage.setItem(STORAGE_KEY, JSON.stringify(latest));
      } catch {
        // Storage full or blocked: only a reload forgets the place.
      }
    };
    // Captured: the scroll of an element does not bubble.
    document.addEventListener('scroll', remember, { capture: true, passive: true });
    window.addEventListener('pagehide', persist);
    return () => {
      history.scrollRestoration = before;
      document.removeEventListener('scroll', remember, { capture: true });
      window.removeEventListener('pagehide', persist);
    };
  }, []);

  useLayoutEffect(() => {
    currentKey.current = key;
    const samePage = lastPath.current === pathname;
    lastPath.current = pathname;

    const target = type === NavigationType.Pop ? positions.current!.get(key) : undefined;
    if (!target) {
      if (type === NavigationType.Replace && samePage) {
        // Another filter or tab: its content starts at the top, the page itself does not move.
        const content = contentArea();
        if (content) content.scrollTop = 0;
      } else {
        write([0, 0, 0]);
      }
      positions.current!.set(key, read());
      return;
    }

    restoring.current = true;
    const until = performance.now() + RESTORE_MS;
    let frame = 0;
    const stop = () => {
      cancelAnimationFrame(frame);
      restoring.current = false;
      for (const event of ['wheel', 'touchstart', 'pointerdown', 'keydown']) {
        window.removeEventListener(event, stop, true);
      }
    };
    const step = () => {
      write(target);
      if (read().every((value, index) => value >= target[index]! - 1)) stop();
      else if (performance.now() < until) frame = requestAnimationFrame(step);
      else stop();
    };
    // Whoever starts to use the page goes on from where they are.
    for (const event of ['wheel', 'touchstart', 'pointerdown', 'keydown']) {
      window.addEventListener(event, stop, true);
    }
    step();
    return stop;
  }, [key, pathname, type]);
}

const scrolls = (element: Element) => {
  if (element.scrollHeight <= element.clientHeight) return false;
  const { overflowY } = getComputedStyle(element);
  return overflowY === 'auto' || overflowY === 'scroll';
};

/** Where a key of the scroll set takes an area, or `null` for any other key. */
function destination(event: KeyboardEvent, area: Element): number | null {
  const page = area.clientHeight * 0.875;
  switch (event.key) {
    case 'PageDown':
      return area.scrollTop + page;
    case 'PageUp':
      return area.scrollTop - page;
    case ' ':
      return area.scrollTop + (event.shiftKey ? -page : page);
    case 'ArrowDown':
      return area.scrollTop + 40;
    case 'ArrowUp':
      return area.scrollTop - 40;
    case 'Home':
      return 0;
    case 'End':
      return area.scrollHeight;
    default:
      return null;
  }
}

/** The controls that use the scroll keys themselves. */
const OWN_KEYS =
  'input, textarea, select, [contenteditable], [role="combobox"], [role="listbox"], [role="grid"], [role="radio"]';

/**
 * The scroll keys move the content from wherever the focus is: the browser only looks at what is
 * around the focus, and with the focus in the menu or the title row that is nothing.
 */
function useScrollKeys() {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.ctrlKey || event.altKey || event.metaKey) return;
      const target = event.target instanceof Element ? event.target : document.body;
      if (target.closest(OWN_KEYS) || document.querySelector('[aria-modal="true"]')) return;
      // Space presses a button.
      if (event.key === ' ' && target.closest('button, summary, [role="button"]')) return;
      for (let around: Element | null = target; around; around = around.parentElement) {
        // The browser scrolls the area around the focus by itself.
        if (around !== document.scrollingElement && scrolls(around)) return;
      }
      const area = [contentArea(), document.querySelector('main')].find(
        (candidate) => candidate && scrolls(candidate),
      );
      if (!area) return;
      const top = destination(event, area);
      if (top === null) return;
      event.preventDefault();
      area.scrollTop = top;
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, []);
}

export function useScrollAreas() {
  useScrollMemory();
  useScrollKeys();
}

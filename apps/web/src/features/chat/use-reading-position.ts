import { useCallback, useLayoutEffect, useRef, useState } from 'react';

/** How close to the end still counts as reading the newest. */
const END_PX = 48;
/** How close to the top the next older page is loaded. */
const TOP_PX = 200;

const isAtEnd = (area: HTMLElement) =>
  area.scrollHeight - area.clientHeight - area.scrollTop <= END_PX;

const topOf = (area: HTMLElement, row: Element) =>
  row.getBoundingClientRect().top - area.getBoundingClientRect().top;

/**
 * Keeps the place in a conversation. At the end it follows what arrives; anywhere else the row
 * being read stays exactly where it is, whatever is added above, below or around it. Rows carry
 * their key in `data-item`.
 *
 * `version` changes when the rows do.
 */
export function useReadingPosition(version: unknown, onNearTop: () => void) {
  const area = useRef<HTMLDivElement>(null);
  // The area only exists once the conversation has loaded: the observer below waits for it.
  const [element, setElement] = useState<HTMLDivElement | null>(null);
  const attach = useCallback((node: HTMLDivElement | null) => {
    area.current = node;
    setElement(node);
  }, []);
  const [atEnd, setAtEnd] = useState(true);
  const following = useRef(true);
  const anchor = useRef<{ key: string; top: number }>(null);

  const remember = useCallback(() => {
    const element = area.current;
    if (!element) return;
    following.current = isAtEnd(element);
    setAtEnd(following.current);
    const row = [...element.querySelectorAll<HTMLElement>('[data-item]')].find(
      (candidate) => topOf(element, candidate) + candidate.getBoundingClientRect().height > 0,
    );
    anchor.current = row ? { key: row.dataset.item!, top: topOf(element, row) } : null;
  }, []);

  const hold = useCallback(() => {
    const element = area.current;
    if (!element) return;
    if (following.current) {
      element.scrollTop = element.scrollHeight;
      return;
    }
    if (!anchor.current) return;
    const { key, top } = anchor.current;
    const row = element.querySelector(`[data-item="${CSS.escape(key)}"]`);
    if (row) element.scrollTop += topOf(element, row) - top;
  }, []);

  useLayoutEffect(hold, [hold, version]);

  // The area shrinks when the field grows or the keyboard opens, and grows back after.
  useLayoutEffect(() => {
    if (!element) return;
    const observer = new ResizeObserver(hold);
    observer.observe(element);
    if (element.firstElementChild) observer.observe(element.firstElementChild);
    return () => observer.disconnect();
  }, [element, hold]);

  const onScroll = () => {
    remember();
    if (area.current && area.current.clientHeight > 0 && area.current.scrollTop < TOP_PX) {
      onNearTop();
    }
  };

  /** Goes to the newest item and follows from there. */
  const goToEnd = useCallback(() => {
    following.current = true;
    setAtEnd(true);
    hold();
  }, [hold]);

  return { area, attach, atEnd, onScroll, goToEnd };
}

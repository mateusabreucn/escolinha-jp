import { useEffect, useState } from 'react';

/**
 * The part of the screen the phone's keyboard leaves free. iOS does not shrink the page for the
 * keyboard, so a `fixed` screen would keep its last lines, the field among them, under it. `null`
 * while the page is zoomed in, or without support: then the CSS size stands.
 */
export function useVisualViewport(enabled: boolean): { top: number; height: number } | null {
  const [area, setArea] = useState<{ top: number; height: number } | null>(null);
  useEffect(() => {
    const viewport = window.visualViewport;
    if (!enabled || !viewport) return;
    const read = () =>
      setArea((before) => {
        if (viewport.scale > 1.01) return null;
        const top = Math.max(0, Math.round(viewport.offsetTop));
        const height = Math.round(viewport.height);
        return before?.top === top && before.height === height ? before : { top, height };
      });
    read();
    viewport.addEventListener('resize', read);
    viewport.addEventListener('scroll', read);
    return () => {
      viewport.removeEventListener('resize', read);
      viewport.removeEventListener('scroll', read);
      setArea(null);
    };
  }, [enabled]);
  return area;
}

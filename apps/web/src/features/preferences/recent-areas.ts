import { navItems, type NavItem } from '@/components/app-shell/nav-items';

/** Shown on the home. */
const SHOWN = 4;
/** One area is not a list worth a title. */
const WORTH_SHOWING = 2;

/** Screens that belong to an area of the menu under another address; the longest prefix first. */
const ELSEWHERE: [prefix: string, area: string][] = [
  ['/chamada/evento', '/eventos'],
  ['/chamada', '/semana'],
  ['/atribuicoes', '/semana'],
];

const areas = navItems.map(({ to }) => to).filter((to) => to !== '/');

const inside = (pathname: string, prefix: string) =>
  pathname === prefix || pathname.startsWith(`${prefix}/`);

/** The menu area a screen is in, or `null`. A detail page counts as its area. */
export function areaOf(pathname: string): string | null {
  return (
    ELSEWHERE.find(([prefix]) => inside(pathname, prefix))?.[1] ??
    areas.find((area) => inside(pathname, area)) ??
    null
  );
}

/** The areas of each person who uses this device, apart from each other. */
export const recentAreasKey = (userId: string) => `escolinha-jp:recent-areas:${userId}`;

/** Only addresses of menu areas come out, whatever is stored. The last visited comes first. */
function read(userId: string): string[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(recentAreasKey(userId)) ?? '[]');
    return Array.isArray(saved)
      ? areas
          .filter((area) => saved.includes(area))
          .sort((a, b) => saved.indexOf(a) - saved.indexOf(b))
      : [];
  } catch {
    return [];
  }
}

/**
 * Remembers that the person opened an area. Never the address itself: it can hold the id of an
 * athlete, a name being searched or a filter.
 */
export function recordArea(userId: string, pathname: string, visible: readonly NavItem[]) {
  const area = areaOf(pathname);
  if (area === null || !visible.some(({ to }) => to === area)) return;
  try {
    const next = [area, ...read(userId).filter((other) => other !== area)];
    localStorage.setItem(recentAreasKey(userId), JSON.stringify(next));
  } catch {
    // Storage is blocked or full: the home does without the list.
  }
}

/**
 * The last areas the person visited, out of the ones they can open now (`visible`). Empty until
 * there are two.
 */
export function recentAreas(userId: string, visible: readonly NavItem[]): NavItem[] {
  const items = read(userId).flatMap((area) => visible.find(({ to }) => to === area) ?? []);
  return items.length < WORTH_SHOWING ? [] : items.slice(0, SHOWN);
}

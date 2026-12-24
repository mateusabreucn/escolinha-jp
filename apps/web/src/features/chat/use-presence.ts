import { useEffect, useState } from 'react';

/**
 * Keeps something mounted while it animates out. Opening again meanwhile takes it from where it is:
 * the state only flips back and the CSS transition turns around.
 */
export function usePresence(present: boolean, exitMs: number): boolean {
  const [mounted, setMounted] = useState(present);
  if (present && !mounted) setMounted(true);
  useEffect(() => {
    if (present || !mounted) return;
    const timer = setTimeout(() => setMounted(false), exitMs);
    return () => clearTimeout(timer);
  }, [present, mounted, exitMs]);
  return present || mounted;
}

import { useEffect, useRef, useState } from 'react';
import { NavigationType, useLocation, useNavigate, useNavigationType } from 'react-router';

/** Marks the history entry that the open chat added on a phone. Never who, never what. */
const FLAG = 'chatOpen';

const asRecord = (state: unknown) =>
  typeof state === 'object' && state !== null ? (state as Record<string, unknown>) : {};

/**
 * Whether the chat is open. From `md` it is just that, and it stays while the pages behind change.
 * On a phone it covers everything, so it is one more step in the history and Back closes it.
 */
export function useChatOpen(wide: boolean) {
  const location = useLocation();
  const navigate = useNavigate();
  const arrivedBy = useNavigationType();
  const flagged = asRecord(location.state)[FLAG] === true;
  const [open, setOpen] = useState(flagged && !wide);

  const addStep = () => {
    const { pathname, search, hash } = location;
    const state = { ...asRecord(location.state), [FLAG]: true };
    void navigate({ pathname, search, hash }, { state });
  };

  const wasFlagged = useRef(flagged);
  useEffect(() => {
    if (wasFlagged.current === flagged) return;
    wasFlagged.current = flagged;
    if (!flagged && (!wide || arrivedBy === NavigationType.Pop)) setOpen(false);
    // The browser's Forward button.
    if (flagged && !wide) setOpen(true);
  }, [flagged, wide, arrivedBy]);

  // Turned into a phone-sized window while open: Back must close it there too.
  const wasWide = useRef(wide);
  useEffect(() => {
    if (wasWide.current === wide) return;
    wasWide.current = wide;
    if (!wide && open && !flagged) addStep();
  });

  return {
    open,
    show: () => {
      setOpen(true);
      if (!wide && !flagged) addStep();
    },
    hide: () => {
      setOpen(false);
      if (flagged) void navigate(-1);
    },
  };
}

import { useEffect, useRef } from 'react';

/** True while the component that asks is still on screen: a closed dialog is not. */
export function useMounted() {
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  return mounted;
}

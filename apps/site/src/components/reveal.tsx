'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';

export interface RevealProps {
  children: ReactNode;
  className?: string;
}

/**
 * Light section reveal using `transform` and `opacity` only.
 * Turns off immediately under `prefers-reduced-motion: reduce`.
 */
export function Reveal({ children, className = '' }: RevealProps) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const node = ref.current;
    if (!node) return;

    if (
      typeof window === 'undefined' ||
      window.matchMedia('(prefers-reduced-motion: reduce)').matches ||
      typeof IntersectionObserver === 'undefined'
    ) {
      setVisible(true);
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setVisible(true);
          observer.disconnect();
        }
      },
      { rootMargin: '0px 0px 40px 0px', threshold: 0.01 },
    );

    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  const motionState = visible
    ? 'translate-y-0 opacity-100'
    : 'translate-y-3 opacity-0 motion-reduce:translate-y-0 motion-reduce:opacity-100';

  return (
    <div
      ref={ref}
      className={`transition-[transform,opacity] duration-500 ease-out motion-reduce:transition-none ${motionState} ${className}`}
    >
      {children}
    </div>
  );
}

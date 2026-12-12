'use client';

import { useEffect, useState } from 'react';

export function useCommandShortcutLabel(): string {
  const [label, setLabel] = useState<string>('');

  useEffect(() => {
    if (typeof window === 'undefined' || typeof navigator === 'undefined') {
      return;
    }

    const compute = () => {
      const hasCoarsePointer =
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(pointer: coarse)').matches;
      const isNarrow = window.innerWidth < 1024;
      const ua = navigator.userAgent || '';
      const isMobileUa = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(
        ua
      );

      if (hasCoarsePointer || isMobileUa || isNarrow) {
        setLabel('');
        return;
      }

      const platformHint = (
        (navigator as Navigator & { userAgentData?: { platform?: string } })
          .userAgentData?.platform ||
        navigator.platform ||
        ua
      ).toLowerCase();

      setLabel(/mac|iphone|ipad|ipod/i.test(platformHint) ? '⌘K' : 'Ctrl K');
    };

    compute();
    window.addEventListener('resize', compute);
    return () => window.removeEventListener('resize', compute);
  }, []);

  return label;
}

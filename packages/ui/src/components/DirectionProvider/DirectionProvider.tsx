'use client';

import type { ReactNode } from 'react';
import { Direction } from 'radix-ui';

/**
 * Radix does not read `dir` from the document. Without this, every Select and
 * other Radix widget renders left-to-right inside an Arabic page.
 */
export function DirectionProvider({ dir, children }: { dir: 'ltr' | 'rtl'; children: ReactNode }) {
  return <Direction.Provider dir={dir}>{children}</Direction.Provider>;
}

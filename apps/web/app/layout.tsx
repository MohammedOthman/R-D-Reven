import type { ReactNode } from 'react';

/**
 * `<html>` belongs to the two things below this that know the language:
 * `[locale]/layout.tsx` and `not-found.tsx`. This file exists because Next
 * needs a layout beside the root `not-found.tsx`.
 */
export default function RootLayout({ children }: { children: ReactNode }) {
  return children;
}

'use client';

import { WorkspaceErrorScreen } from '@/src/components/WorkspaceErrorScreen';

/** Catches what `(app)/error.tsx` cannot: a failure in that group's own layout, such as the API being down. */
export default function LocaleError({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <main className="flex min-h-dvh items-center justify-center p-6">
      <WorkspaceErrorScreen reset={reset} />
    </main>
  );
}

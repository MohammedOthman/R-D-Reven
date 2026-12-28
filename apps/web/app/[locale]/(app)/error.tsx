'use client';

import { WorkspaceErrorScreen } from '@/src/components/WorkspaceErrorScreen';

export default function WorkspaceError({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return <WorkspaceErrorScreen reset={reset} />;
}

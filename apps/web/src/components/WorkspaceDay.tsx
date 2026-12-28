'use client';

import { useWorkspaceDay } from './WorkspaceFormat';

/** `WorkspaceDate` for a calendar day. See `useWorkspaceDay`. */
export function WorkspaceDay({ value }: { value: string }) {
  const formatDay = useWorkspaceDay();
  return <time dateTime={value.slice(0, 10)}>{formatDay(value)}</time>;
}

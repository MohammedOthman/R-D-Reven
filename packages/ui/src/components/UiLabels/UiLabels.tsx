'use client';

import { createContext, useContext, useMemo, type ReactNode } from 'react';

/** Every word these components show or announce when the caller gives none. */
export interface UiLabels {
  clearSearch: string;
  close: string;
  dismissToast: string;
  errorDescription: string;
  errorTitle: string;
  forbiddenDescription: string;
  forbiddenTitle: string;
  loading: string;
  loadingTable: string;
  noRecords: string;
  /** Said before each toast. */
  notification: string;
  /** Names the toast region. `hotkey` is the key that moves focus there. */
  notifications: (hotkey: string) => string;
  optional: string;
  primaryNavigation: string;
  showMore: (remaining: number) => string;
  toggleNavigation: string;
  toggleSidebar: string;
}

const englishLabels: UiLabels = {
  clearSearch: 'Clear search',
  close: 'Close',
  dismissToast: 'Dismiss',
  errorDescription: 'The request failed. Try again, or contact support if this keeps happening.',
  errorTitle: 'Something went wrong',
  forbiddenDescription: 'Ask a workspace admin if you believe this is a mistake.',
  forbiddenTitle: "You don't have access to this",
  loading: 'Loading…',
  loadingTable: 'Loading table data',
  noRecords: 'No records yet',
  notification: 'Notification',
  notifications: (hotkey) => `Notifications (${hotkey})`,
  optional: '(optional)',
  primaryNavigation: 'Primary navigation',
  showMore: (remaining) => `Show more (${remaining} left)`,
  toggleNavigation: 'Toggle navigation',
  toggleSidebar: 'Toggle sidebar',
};

const UiLabelsContext = createContext<UiLabels>(englishLabels);

/**
 * Gives every component below it the reader's language in one place. A label
 * passed to a component directly still wins.
 */
export function UiLabelsProvider({
  labels,
  children,
}: {
  labels: Partial<UiLabels>;
  children: ReactNode;
}) {
  const value = useMemo(() => ({ ...englishLabels, ...labels }), [labels]);
  return <UiLabelsContext.Provider value={value}>{children}</UiLabelsContext.Provider>;
}

export function useUiLabels(): UiLabels {
  return useContext(UiLabelsContext);
}

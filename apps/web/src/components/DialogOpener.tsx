'use client';

import { Button, type ButtonProps } from '@revn/ui';

/**
 * A button that opens a dialog about a record. While the page is refreshing it
 * still holds the old version, so it ignores clicks. It is not `disabled`,
 * because focus returns here when the dialog closes, and a disabled button
 * would leave a keyboard user at the top of the page.
 */
export function DialogOpener({
  busy,
  onClick,
  className = '',
  ...props
}: Omit<ButtonProps, 'loading' | 'disabled'> & { busy: boolean }) {
  return (
    <Button
      {...props}
      aria-disabled={busy || undefined}
      onClick={busy ? undefined : onClick}
      className={`aria-disabled:cursor-default aria-disabled:opacity-50 ${className}`}
    />
  );
}

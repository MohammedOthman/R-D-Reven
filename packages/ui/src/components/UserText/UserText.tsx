import type { ReactNode } from 'react';
import { cn } from '../../lib/cn';

/**
 * One line of text a person typed: a name, a company. It may run the other way
 * from the page, so it takes its direction from its own letters. Otherwise an
 * Arabic page cuts "Riyadh Cloud Holding" to "…Cloud Holding", losing the part
 * that tells it apart.
 */
export function UserText({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <bdi className={cn('inline-block max-w-full truncate align-bottom', className)}>{children}</bdi>
  );
}

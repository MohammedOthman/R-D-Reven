'use client';

import type { ReactNode } from 'react';
import { AlertOctagon } from 'lucide-react';
import { cn } from '../../lib/cn';
import { useUiLabels } from '../UiLabels';

export interface ErrorStateProps {
  title?: string;
  description?: string;
  action?: ReactNode;
  className?: string;
}

export function ErrorState({ title, description, action, className }: ErrorStateProps) {
  const labels = useUiLabels();
  return (
    <div
      role="alert"
      className={cn(
        'bg-card flex flex-col items-center justify-center gap-3 rounded-lg border border-[var(--border-default)] px-6 py-16 text-center',
        className,
      )}
    >
      <div className="bg-status-alert/10 text-status-alert flex size-12 items-center justify-center rounded-full">
        <AlertOctagon className="size-6" aria-hidden="true" />
      </div>
      <p className="font-display text-ink text-base font-bold tracking-[var(--tracking-display)]">
        {title ?? labels.errorTitle}
      </p>
      <p className="font-body text-muted-body max-w-sm text-sm">
        {description ?? labels.errorDescription}
      </p>
      {action && <div className="mt-2">{action}</div>}
    </div>
  );
}

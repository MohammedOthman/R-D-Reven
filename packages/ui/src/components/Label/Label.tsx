'use client';

import { forwardRef } from 'react';
import type { LabelHTMLAttributes } from 'react';
import { cn } from '../../lib/cn';
import { useUiLabels } from '../UiLabels';

export interface LabelProps extends LabelHTMLAttributes<HTMLLabelElement> {
  required?: boolean;
  optional?: boolean;
  /** Shown after an optional field's name. */
  optionalLabel?: string;
}

export const Label = forwardRef<HTMLLabelElement, LabelProps>(
  ({ className, required, optional, optionalLabel, children, ...props }, ref) => {
    const labels = useUiLabels();
    return (
      <label
        ref={ref}
        className={cn(
          'font-body text-ink inline-flex items-center gap-1 text-sm font-medium',
          className,
        )}
        {...props}
      >
        {children}
        {required && (
          <span className="text-status-alert" aria-hidden="true">
            *
          </span>
        )}
        {/* The space keeps the two words apart when read aloud. */}
        {optional && ' '}
        {optional && (
          <span className="text-muted-tertiary text-xs font-normal">
            {optionalLabel ?? labels.optional}
          </span>
        )}
      </label>
    );
  },
);
Label.displayName = 'Label';

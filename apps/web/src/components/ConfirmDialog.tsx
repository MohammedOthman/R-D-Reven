'use client';

import { useState, type FormEvent, type ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import {
  Button,
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  FormField,
  Textarea,
} from '@revn/ui';
import { useApiErrorMessage } from '@/src/lib/api/use-api-error';
import { FormError } from './FormError';

/**
 * Asks before something that cannot be undone. Render it only while it is
 * open. `onConfirm` does the work: when it resolves the dialog closes, and
 * when it throws the dialog stays open and says why.
 */
export function ConfirmDialog({
  title,
  description,
  confirmLabel,
  destructive = true,
  reason,
  children,
  onConfirm,
  onClose,
}: {
  title: string;
  description: string;
  confirmLabel: string;
  destructive?: boolean;
  /** Adds a note field. Its text reaches `onConfirm`, or undefined when left blank. */
  reason?: { label: string; hint?: string; required?: boolean };
  children?: ReactNode;
  onConfirm: (reason: string | undefined) => Promise<unknown>;
  onClose: () => void;
}) {
  const t = useTranslations('common');
  const apiErrorMessage = useApiErrorMessage();
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await onConfirm(text.trim() || undefined);
      onClose();
    } catch (err) {
      setError(apiErrorMessage(err, t('actionFailed')));
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent closeLabel={t('cancel')}>
        <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
            <DialogDescription>{description}</DialogDescription>
          </DialogHeader>
          {children}
          {reason && (
            <FormField id="confirm-reason" label={reason.label} hint={reason.hint}>
              <Textarea
                id="confirm-reason"
                required={reason.required}
                value={text}
                onChange={(event) => setText(event.target.value)}
              />
            </FormField>
          )}
          <FormError message={error} />
          <DialogFooter>
            <DialogClose asChild>
              <Button type="button" variant="ghost" disabled={busy}>
                {t('cancel')}
              </Button>
            </DialogClose>
            <Button
              type="submit"
              variant={destructive ? 'destructive' : 'primary'}
              loading={busy}
              disabled={reason?.required && !text.trim()}
            >
              {confirmLabel}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

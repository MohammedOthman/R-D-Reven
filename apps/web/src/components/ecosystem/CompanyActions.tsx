'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { Archive, Pencil, RotateCcw } from 'lucide-react';
import { useToast } from '@revn/ui';
import { ConfirmDialog } from '@/src/components/ConfirmDialog';
import { useApiErrorMessage } from '@/src/lib/api/use-api-error';
import { getAccount, updateAccount } from '@/src/lib/ecosystem/client';
import type { ArchivedAccount, EcosystemAccount } from '@/src/lib/ecosystem/types';
import { useRefresh } from '@/src/lib/use-refresh';
import { CompanyDialog } from './CompanyDialog';
import { isolate } from './ecosystem-visuals';

/**
 * Edit and Archive for one company. The profile page has its details already;
 * on the map only its id is known, so they are fetched when a button is
 * pressed.
 */
export function CompanyActions({
  tenantId,
  company,
  className = 'eco-action-btn',
}: {
  tenantId: string;
  company: EcosystemAccount | { id: string };
  className?: string;
}) {
  const t = useTranslations('ecosystem');
  const { toast } = useToast();
  const apiErrorMessage = useApiErrorMessage();
  const [refreshing, refresh] = useRefresh();
  const [loading, setLoading] = useState(false);
  const [open, setOpen] = useState<{
    kind: 'edit' | 'archive';
    account: EcosystemAccount;
  } | null>(null);

  const start = async (kind: 'edit' | 'archive') => {
    if ('version' in company) {
      setOpen({ kind, account: company });
      return;
    }
    setLoading(true);
    try {
      const { account } = await getAccount(tenantId, company.id);
      setOpen({ kind, account });
    } catch (error) {
      toast({
        title: t('edit.loadError'),
        description: apiErrorMessage(error, t('genericError')),
        variant: 'error',
      });
    } finally {
      setLoading(false);
    }
  };

  // aria-disabled, not disabled: focus comes back to these buttons when the
  // dialog closes, and a disabled button would drop it.
  const busy = loading || refreshing;
  return (
    <>
      <button
        type="button"
        className={className}
        aria-disabled={busy || undefined}
        onClick={busy ? undefined : () => void start('edit')}
      >
        <Pencil className="size-3.5" aria-hidden="true" />
        {t('edit.action')}
      </button>
      <button
        type="button"
        className={className}
        aria-disabled={busy || undefined}
        onClick={busy ? undefined : () => void start('archive')}
      >
        <Archive className="size-3.5" aria-hidden="true" />
        {t('archive.action')}
      </button>

      {open?.kind === 'edit' && (
        <CompanyDialog
          tenantId={tenantId}
          account={open.account}
          onClose={() => setOpen(null)}
          onSaved={refresh}
        />
      )}
      {open?.kind === 'archive' && (
        <ConfirmDialog
          title={t('archive.title', { name: isolate(open.account.name) })}
          description={t('archive.description')}
          confirmLabel={t('archive.confirm')}
          destructive={false}
          onConfirm={async () => {
            await updateAccount(tenantId, open.account.id, {
              version: open.account.version,
              status: 'ARCHIVED',
            });
            toast({ title: t('archive.doneTitle'), description: t('archive.doneDescription') });
            refresh();
          }}
          onClose={() => setOpen(null)}
        />
      )}
    </>
  );
}

export function RestoreCompanyButton({
  tenantId,
  account,
  className = 'eco-action-btn',
}: {
  tenantId: string;
  account: Pick<ArchivedAccount, 'id' | 'name' | 'version'>;
  className?: string;
}) {
  const t = useTranslations('ecosystem');
  const { toast } = useToast();
  const apiErrorMessage = useApiErrorMessage();
  const [refreshing, refresh] = useRefresh();
  const [restoring, setRestoring] = useState(false);

  const restore = async () => {
    setRestoring(true);
    try {
      await updateAccount(tenantId, account.id, { version: account.version, status: 'ACTIVE' });
      toast({ title: t('archive.restoredTitle'), description: t('archive.restoredDescription') });
      refresh();
    } catch (error) {
      toast({
        title: t('archive.restoreError'),
        description: apiErrorMessage(error, t('genericError')),
        variant: 'error',
      });
    } finally {
      setRestoring(false);
    }
  };

  return (
    <button
      type="button"
      className={className}
      disabled={restoring || refreshing}
      aria-label={t('archive.restoreNamed', { name: account.name })}
      onClick={() => void restore()}
    >
      <RotateCcw className="size-3.5" aria-hidden="true" />
      {t('archive.restore')}
    </button>
  );
}

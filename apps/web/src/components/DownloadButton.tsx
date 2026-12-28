'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { Download } from 'lucide-react';
import { Button, useToast } from '@revn/ui';
import { apiDownload } from '@/src/lib/api/client';
import { useApiErrorMessage } from '@/src/lib/api/use-api-error';
import { saveFile } from '@/src/lib/save-file';

/**
 * Downloads a file from the API. A plain link cannot: once the 15-minute
 * access token has expired nothing renews it, and the new tab shows the API's
 * raw refusal.
 */
export function DownloadButton({
  path,
  fileName,
  label,
}: {
  path: string;
  fileName: string;
  label: string;
}) {
  const t = useTranslations('common');
  const { toast } = useToast();
  const apiErrorMessage = useApiErrorMessage();
  const [busy, setBusy] = useState(false);

  const download = async () => {
    setBusy(true);
    try {
      saveFile(await apiDownload(path), fileName);
    } catch (error) {
      toast({
        title: t('downloadFailed'),
        description: apiErrorMessage(error, t('actionFailed')),
        variant: 'error',
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Button type="button" variant="link" loading={busy} onClick={download} className="gap-1.5">
      {!busy && <Download className="size-4" aria-hidden="true" />}
      {label}
    </Button>
  );
}

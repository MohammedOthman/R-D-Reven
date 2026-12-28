'use client';

import { useCallback } from 'react';
import { useTranslations } from 'next-intl';
import type { MemberSummary } from './types';

/** A person's name, saying so when they are no longer active: records keep naming people who left. */
export function useMemberLabel() {
  const t = useTranslations('administration');
  return useCallback(
    (member: MemberSummary) =>
      member.status === 'ACTIVE' ? member.name : t('memberLeft', { name: member.name }),
    [t],
  );
}

'use client';

import { useState } from 'react';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@revn/ui';
import { pickableMembers, type MemberSummary } from '@/src/lib/members/types';
import { useMemberLabel } from '@/src/lib/members/use-member-label';

const NONE = '__none__';

/**
 * Picks one person. Offers active members, plus whoever the record already
 * names: if they have left, the field must still show them, not look empty.
 */
export function PersonSelect({
  id,
  members,
  value,
  onChange,
  emptyLabel,
  'aria-describedby': describedBy,
}: {
  id: string;
  members: MemberSummary[];
  value: string | null;
  onChange: (userId: string | null) => void;
  /** The choice that means nobody. */
  emptyLabel: string;
  'aria-describedby'?: string;
}) {
  const [saved] = useState(value);
  const memberLabel = useMemberLabel();

  return (
    <Select value={value ?? NONE} onValueChange={(next) => onChange(next === NONE ? null : next)}>
      <SelectTrigger id={id} aria-describedby={describedBy}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={NONE}>{emptyLabel}</SelectItem>
        {pickableMembers(members, saved).map((m) => (
          <SelectItem key={m.id} value={m.id}>
            {memberLabel(m)}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

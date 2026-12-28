'use client';

import { useState } from 'react';
import { pickableMembers, type MemberSummary } from '@/src/lib/members/types';
import { useMemberLabel } from '@/src/lib/members/use-member-label';

/** Picks any number of people. Like `PersonSelect`, it keeps former members who are already chosen. */
export function PeoplePicker({
  legend,
  members,
  value,
  onChange,
}: {
  legend: string;
  members: MemberSummary[];
  value: string[];
  onChange: (userIds: string[]) => void;
}) {
  const [saved] = useState(value);
  const memberLabel = useMemberLabel();

  return (
    <fieldset className="flex min-w-0 flex-col gap-1.5">
      <legend className="font-body text-ink mb-1.5 text-sm font-medium">{legend}</legend>
      <div className="max-h-48 overflow-y-auto rounded-md border border-[var(--border-default)] px-3 py-1">
        {pickableMembers(members, ...saved).map((m) => (
          <label key={m.id} className="text-ink flex min-h-11 items-center gap-2.5 text-sm">
            <input
              type="checkbox"
              className="accent-accent size-4 shrink-0"
              checked={value.includes(m.id)}
              onChange={(event) =>
                onChange(
                  event.target.checked ? [...value, m.id] : value.filter((id) => id !== m.id),
                )
              }
            />
            {memberLabel(m)}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

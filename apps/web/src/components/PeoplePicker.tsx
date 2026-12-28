'use client';

import { useState } from 'react';
import { activeMembers, type MemberSummary } from '@/src/lib/members/types';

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
  const active = activeMembers(members);
  const former = members.filter((m) => saved.includes(m.id) && !active.includes(m));

  return (
    <fieldset className="flex min-w-0 flex-col gap-1.5">
      <legend className="font-body text-ink mb-1.5 text-sm font-medium">{legend}</legend>
      <div className="max-h-48 overflow-y-auto rounded-md border border-[var(--border-default)] px-3 py-1">
        {[...active, ...former].map((m) => (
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
            {m.name}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

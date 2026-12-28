import type { ReactNode } from 'react';

/** A labelled value on a record. Put these inside a `FactGrid`. */
export function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-muted-body text-xs tracking-[var(--tracking-label)] uppercase">
        {label}
      </dt>
      {/* Isolated so that English text keeps its order and punctuation on an Arabic page. */}
      <dd className="text-ink break-words whitespace-pre-wrap">
        <bdi>{children}</bdi>
      </dd>
    </div>
  );
}

export function FactGrid({ children }: { children: ReactNode }) {
  return <dl className="grid grid-cols-2 gap-4 text-sm sm:grid-cols-4">{children}</dl>;
}

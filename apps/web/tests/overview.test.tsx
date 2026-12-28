import { beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { NextIntlClientProvider, createTranslator } from 'next-intl';
import type { ReactNode } from 'react';
import en from '../messages/en.json';
import ar from '../messages/ar.json';
import CommandCenterPage, { generateMetadata } from '@/app/[locale]/(app)/workspace/page';
import { workspaceMetadata } from '@/src/lib/workspace-metadata';
import type { MembershipRole } from '@/src/lib/tenant/types';

const session = vi.hoisted(() => ({ role: 'OWNER', dashboard: {} as object }));

vi.mock('server-only', () => ({}));
vi.mock('next-intl/server', () => ({
  setRequestLocale: vi.fn(),
  getTranslations: async (options: string | { locale: string }) =>
    createTranslator({
      locale: typeof options === 'string' ? 'en' : options.locale,
      messages: typeof options !== 'string' && options.locale === 'ar' ? ar : en,
      namespace: typeof options === 'string' ? (options as 'visual') : undefined,
    }),
}));
vi.mock('@/src/i18n/navigation', () => ({
  Link: ({ href, children }: { href: string; children: ReactNode }) => (
    <a href={href}>{children}</a>
  ),
}));
vi.mock('@/src/lib/tenant/session', () => ({
  getCurrentTenant: async () => ({ tenant: { id: 't' }, role: session.role }),
}));
vi.mock('@/src/lib/dashboard/session', () => ({ getDashboard: async () => session.dashboard }));
vi.mock('@/src/lib/partnerships/session', () => ({ getPartnerships: async () => [] }));
vi.mock('@/src/lib/partners/session', () => ({ getPartners: async () => [] }));
vi.mock('@/src/lib/members/session', () => ({ getMemberDirectory: async () => [] }));

const kpis = {
  activePartnerships: 1,
  atRiskPartnerships: 0,
  openInitiatives: 4,
  pendingDecisions: 0,
  reviewsDue: 1,
  outcomesAwaitingVerification: 2,
};
const dashboard = {
  kpis,
  exceptions: {
    atRiskPartnerships: [],
    blockedInitiatives: [{ id: 'i1', objective: 'Blocked launch' }],
    blockedActions: [{ id: 'a1', title: 'Blocked task' }],
    rejectedOutcomes: [],
  },
  reviewsDue: [{ id: 's1', nextReviewAt: '2027-03-01T00:00:00.000Z' }],
  pendingDecisions: [],
  initiativesNeedingAttention: [],
};

const params = Promise.resolve({ locale: 'en' });
async function show(role: MembershipRole, data: object) {
  session.role = role;
  session.dashboard = data;
  render(
    <NextIntlClientProvider locale="en" messages={en}>
      {await CommandCenterPage({ params })}
    </NextIntlClientProvider>,
  );
}
const linksToInitiatives = () =>
  screen
    .getAllByRole('link')
    .filter((link) => link.getAttribute('href')!.startsWith('/initiatives'));

beforeEach(cleanup);

describe('overview', () => {
  it('leaves initiatives out for a Reviewer instead of showing zeros', async () => {
    await show('REVIEWER', {
      ...dashboard,
      kpis: { ...kpis, openInitiatives: null },
      exceptions: { ...dashboard.exceptions, blockedInitiatives: [], blockedActions: [] },
    });
    expect(screen.queryByText('Open initiatives')).toBeNull();
    expect(screen.queryByText('Initiatives to follow up')).toBeNull();
    expect(screen.queryByText(/blocked/i)).toBeNull();
    expect(linksToInitiatives()).toEqual([]);
    expect(screen.getByText('Outcomes awaiting verification', { selector: 'p' })).toBeVisible();
  });

  it('hides them from a Reviewer even if the API sends them', async () => {
    await show('REVIEWER', dashboard);
    expect(screen.queryByText('Open initiatives')).toBeNull();
    expect(screen.queryByText('Blocked launch')).toBeNull();
    expect(screen.queryByText('Blocked task')).toBeNull();
  });

  it('still shows them to an Owner', async () => {
    await show('OWNER', dashboard);
    expect(screen.getByText('Blocked launch')).toBeInTheDocument();
    expect(screen.getByText('Blocked task')).toBeInTheDocument();
    expect(linksToInitiatives().length).toBeGreaterThan(1);
  });

  it('shows a review date as the day it was set to', async () => {
    await show('OWNER', dashboard);
    expect(screen.getByText('Mar 1, 2027')).toHaveAttribute('datetime', '2027-03-01');
  });
});

describe('page titles', () => {
  it('names the page in the reader’s language', async () => {
    expect(await generateMetadata({ params })).toEqual({ title: 'Command Center · Reven' });
    expect(await workspaceMetadata(Promise.resolve({ locale: 'ar' }), 'initiatives.title')).toEqual(
      { title: 'المبادرات · Reven' },
    );
  });
});

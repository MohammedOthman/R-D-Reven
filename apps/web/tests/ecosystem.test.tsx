import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { NextIntlClientProvider, createTranslator } from 'next-intl';
import type { ReactNode } from 'react';
import { ToastProvider } from '@revn/ui';
import enMessages from '../messages/en.json';
import arMessages from '../messages/ar.json';
import { EcosystemContent } from '@/app/[locale]/(app)/ecosystem/EcosystemContent';
import { EcosystemLoadError } from '@/app/[locale]/(app)/ecosystem/EcosystemLoadError';
import { ApiError } from '@/src/lib/api/error';
import { CompanyActions } from '@/src/components/ecosystem/CompanyActions';
import { GROUP_PALETTE, groupName } from '@/src/components/ecosystem/ecosystem-visuals';
import {
  companyInDirection,
  frame,
  labelWidth,
  placeLabels,
  shortLabel,
  unitsPerPixel,
  wholeMap,
  zoomAt,
} from '@/src/components/ecosystem/map-geometry';
import { EcosystemGraphCanvas } from '@/src/components/ecosystem/EcosystemGraphCanvas';
import type { EcosystemAccount, EcosystemGraph } from '@/src/lib/ecosystem/types';

const routerRefresh = vi.fn();

vi.mock('@/src/i18n/navigation', () => ({
  Link: ({
    href,
    children,
    className,
    onClick,
  }: {
    href: string;
    children: ReactNode;
    className?: string;
    onClick?: React.MouseEventHandler<HTMLAnchorElement>;
  }) => (
    <a href={href} className={className} onClick={onClick}>
      {children}
    </a>
  ),
  useRouter: () => ({
    refresh: routerRefresh,
    push: vi.fn(),
    replace: vi.fn(),
  }),
}));

const rebuildMock = vi.fn();
const seedMock = vi.fn();
const createMock = vi.fn();
const updateMock = vi.fn();
const getAccountMock = vi.fn();

vi.mock('@/src/lib/ecosystem/client', () => ({
  rebuildEcosystemGraph: (...args: unknown[]) => rebuildMock(...args),
  seedEcosystemExample: (...args: unknown[]) => seedMock(...args),
  createAccount: (...args: unknown[]) => createMock(...args),
  updateAccount: (...args: unknown[]) => updateMock(...args),
  getAccount: (...args: unknown[]) => getAccountMock(...args),
}));

const sampleGraph: EcosystemGraph = {
  world: { width: 1000, height: 680 },
  nodes: [
    {
      id: 'acc-1',
      name: 'Riyadh Pay',
      group: 0,
      headcount: 420,
      hqCity: 'Riyadh',
      hqCountry: 'Saudi Arabia',
      centrality: 0.42,
      radius: 24,
      x: 260,
      y: 260,
    },
    {
      id: 'acc-2',
      name: 'Jeddah Commerce',
      group: 0,
      headcount: 180,
      hqCity: 'Jeddah',
      hqCountry: 'Saudi Arabia',
      centrality: 0.25,
      radius: 24,
      x: 470,
      y: 220,
    },
    {
      id: 'acc-3',
      name: 'Dammam Cloud',
      group: 1,
      headcount: 95,
      hqCity: 'Dammam',
      hqCountry: 'Saudi Arabia',
      centrality: 0.19,
      radius: 24,
      x: 520,
      y: 410,
    },
    {
      id: 'acc-4',
      name: 'Khobar Freight',
      group: 1,
      headcount: 310,
      hqCity: 'Khobar',
      hqCountry: 'Saudi Arabia',
      centrality: 0.14,
      radius: 24,
      x: 740,
      y: 340,
    },
  ],
  edges: [
    {
      source: 'acc-1',
      target: 'acc-2',
      score: 0.72,
      components: [
        { family: 'technologies', score: 0.8, evidence: ['Snowflake', 'Stripe'] },
        { family: 'keywords', score: 0.64, evidence: ['payments', 'checkout'] },
      ],
    },
    {
      source: 'acc-1',
      target: 'acc-3',
      score: 0.51,
      components: [
        { family: 'technologies', score: 0.55, evidence: ['AWS'] },
        { family: 'industries', score: 0.45, evidence: ['518210'] },
        { family: 'lists', score: 0.4, evidence: ['Q4 Priority'] },
      ],
    },
    {
      source: 'acc-2',
      target: 'acc-4',
      score: 0.63,
      components: [{ family: 'keywords', score: 0.7, evidence: ['logistics', 'fulfillment'] }],
    },
  ],
  groups: [
    { id: 0, label: 'Payments & Commerce', members: 2, topTerms: ['payments', 'checkout'] },
    { id: 1, label: 'Cloud & Logistics', members: 2, topTerms: ['cloud', 'logistics'] },
  ],
  provenance: {
    calculationVersion: 'ecosystem-v1',
    refreshedAt: '2026-11-20T12:00:00.000Z',
    weights: { technologies: 0.4, keywords: 0.35, industries: 0.15, lists: 0.1 },
    source: 'stored',
  },
};

function renderWithIntl(ui: ReactNode, locale: 'en' | 'ar' = 'en') {
  return render(
    <NextIntlClientProvider locale={locale} messages={locale === 'en' ? enMessages : arMessages}>
      <ToastProvider>{ui}</ToastProvider>
    </NextIntlClientProvider>,
  );
}

/** Each name sits in its own element, so the pair has to be read from their parent. */
const pair = (text: string) => (_: string, element: Element | null) =>
  element?.className === 'eco-compare-pair' && element.textContent === text;

afterEach(() => {
  vi.clearAllMocks();
});

describe('Ecosystem studio experience', () => {
  it('syncs search & group filters across the map and company directory and resets cleanly', () => {
    renderWithIntl(
      <EcosystemContent
        tenantId="tenant-1"
        graph={sampleGraph}
        pilotMode={false}
        currentRole="OWNER"
      />,
    );

    expect(screen.getAllByText('Showing 4 of 4')).toHaveLength(2);

    // Search by city ("Jeddah") filters both table rows and map node opacity
    const search = screen.getByRole('searchbox', { name: 'Search by company, city, or group' });
    fireEvent.change(search, { target: { value: 'Jeddah' } });

    expect(screen.getAllByText('Showing 1 of 4')).toHaveLength(2);
    const table = screen.getByRole('table');
    expect(table.querySelectorAll('tbody tr')).toHaveLength(1);
    expect(within(table).getByText('Jeddah Commerce')).toBeInTheDocument();

    const riyadhNode = document.querySelector('[data-node="acc-1"]');
    const jeddahNode = document.querySelector('[data-node="acc-2"]');
    expect(riyadhNode).toHaveAttribute('opacity', '0.22');
    expect(jeddahNode).not.toHaveAttribute('opacity', '0.22');

    // Non-matching query displays empty filter state and "Show all companies" resets both
    fireEvent.change(search, { target: { value: 'NoSuchCompany' } });
    expect(screen.getAllByText('Showing 0 of 4')).toHaveLength(2);
    expect(screen.getAllByText('No matching companies').length).toBeGreaterThanOrEqual(1);

    fireEvent.click(screen.getAllByRole('button', { name: 'Show all companies' })[0]!);
    expect(screen.getAllByText('Showing 4 of 4')).toHaveLength(2);

    // Group filter pill filters both map & directory by group
    const cloudPill = screen.getByRole('button', { name: /Cloud & Logistics/ });
    fireEvent.click(cloudPill);
    expect(cloudPill).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getAllByText('Showing 2 of 4')).toHaveLength(2);
    const filteredTable = screen.getByRole('table');
    expect(filteredTable.querySelectorAll('tbody tr')).toHaveLength(2);
    expect(within(filteredTable).getByText('Dammam Cloud')).toBeInTheDocument();
    expect(within(filteredTable).getByText('Khobar Freight')).toBeInTheDocument();
  });

  it('compares any neighbour from the inspector list, via map edge clicks, and focuses a neighbour', () => {
    renderWithIntl(
      <EcosystemContent
        tenantId="tenant-1"
        graph={sampleGraph}
        pilotMode={false}
        currentRole="OWNER"
      />,
    );

    const inspector = screen.getByRole('complementary');
    const whySection = document.querySelector('[data-why-match="true"]') as HTMLElement;
    expect(whySection).toBeTruthy();
    // Default compares Riyadh Pay ↔ Jeddah Commerce (72%)
    expect(within(whySection).getByText(pair('Riyadh Pay ↔ Jeddah Commerce'))).toBeInTheDocument();
    expect(within(whySection).getByText('Snowflake')).toBeInTheDocument();

    // Clicking secondary neighbour ("Dammam Cloud") in Closest matches updates Why they match
    const dammamCompareBtn = within(inspector).getByRole('button', {
      name: /Dammam Cloud.*51% match/i,
    });
    fireEvent.click(dammamCompareBtn);
    expect(within(whySection).getByText(pair('Riyadh Pay ↔ Dammam Cloud'))).toBeInTheDocument();
    expect(within(whySection).getByText('AWS')).toBeInTheDocument();
    expect(within(whySection).getByText('Q4 Priority')).toBeInTheDocument();

    // Clicking an edge directly on the map (Jeddah Commerce ↔ Khobar Freight) updates Why they match
    const remoteEdge = document.querySelector('[data-edge="acc-2|acc-4"]') as Element;
    expect(remoteEdge).toBeTruthy();
    fireEvent.click(remoteEdge);
    expect(
      within(whySection).getByText(pair('Jeddah Commerce ↔ Khobar Freight')),
    ).toBeInTheDocument();
    expect(within(whySection).getByText('logistics')).toBeInTheDocument();

    // Quick-focus button switches the selected company
    const focusBtn = screen.getByRole('button', { name: 'Focus Khobar Freight' });
    fireEvent.click(focusBtn);
    expect(
      within(screen.getByRole('complementary')).getByRole('heading', { name: 'Khobar Freight' }),
    ).toBeInTheDocument();
  });

  it('auto-selects the first company when an empty workspace receives data after seeding', () => {
    const emptyGraph: EcosystemGraph = {
      ...sampleGraph,
      nodes: [],
      edges: [],
      groups: [],
    };

    const { rerender } = renderWithIntl(
      <EcosystemContent
        tenantId="tenant-1"
        graph={emptyGraph}
        pilotMode={true}
        currentRole="OWNER"
      />,
    );

    expect(screen.getByText('No companies on the map yet')).toBeInTheDocument();

    rerender(
      <NextIntlClientProvider locale="en" messages={enMessages}>
        <ToastProvider>
          <EcosystemContent
            tenantId="tenant-1"
            graph={sampleGraph}
            pilotMode={true}
            currentRole="OWNER"
          />
        </ToastProvider>
      </NextIntlClientProvider>,
    );

    // First company is automatically selected and shown in the inspector
    expect(
      within(screen.getByRole('complementary')).getByRole('heading', { name: 'Riyadh Pay' }),
    ).toBeInTheDocument();
  });

  it('supports Focus / Full map lenses, midpoint match badges, and hover preview cards', () => {
    renderWithIntl(
      <EcosystemContent
        tenantId="tenant-1"
        graph={sampleGraph}
        pilotMode={false}
        currentRole="OWNER"
      />,
    );

    const svg = screen.getByRole('group', { name: 'Company ecosystem map' });
    expect(svg).toHaveAttribute('data-lens', 'focus');

    // Focus lens marks 2-step warm bridge path (Jeddah Commerce -> Khobar Freight)
    expect(document.querySelector('[data-edge-kind="bridge"]')).toBeTruthy();

    // Midpoint match percentage badge renders at t = 0.5 of compared arc (72%)
    const midpointBadge = document.querySelector('[data-midpoint-badge="true"]');
    expect(midpointBadge).toBeTruthy();
    expect(midpointBadge?.textContent).toBe('72%');

    // Toggle to Full map lens
    const fullMapBtn = screen.getByRole('button', { name: 'Full map' });
    fireEvent.click(fullMapBtn);
    expect(fullMapBtn).toHaveAttribute('aria-pressed', 'true');
    expect(svg).toHaveAttribute('data-lens', 'full');

    // Hover a 1-hop neighbour -> floating dark glass preview card shows direct match %
    const jeddahNode = document.querySelector('[data-node="acc-2"]') as Element;
    fireEvent.mouseEnter(jeddahNode);
    const hoverCard = document.querySelector('[data-hover-card="true"]') as HTMLElement;
    expect(hoverCard).toBeTruthy();
    expect(within(hoverCard).getByText('Jeddah Commerce')).toBeInTheDocument();
    expect(within(hoverCard).getByText('Jeddah')).toBeInTheDocument();
    expect(within(hoverCard).getByText('72% direct match')).toBeInTheDocument();
    fireEvent.mouseLeave(jeddahNode);
    expect(document.querySelector('[data-hover-card="true"]')).toBeNull();

    // Hover a 2-hop company -> hover card shows 2-step reach via bridge company
    const khobarNode = document.querySelector('[data-node="acc-4"]') as Element;
    fireEvent.mouseEnter(khobarNode);
    const twoStepCard = document.querySelector('[data-hover-card="true"]') as HTMLElement;
    expect(
      within(twoStepCard).getByText(/2 steps away via \W?Jeddah Commerce/),
    ).toBeInTheDocument();
  });

  it('gates Refresh map to Owner/Admin and wires it to rebuildEcosystemGraph', async () => {
    rebuildMock.mockResolvedValue({ result: { accounts: 4, edges: 3 } });

    const { unmount } = renderWithIntl(
      <EcosystemContent
        tenantId="tenant-42"
        graph={sampleGraph}
        pilotMode={false}
        currentRole="ADMIN"
      />,
    );

    const refreshBtn = screen.getByRole('button', { name: 'Refresh map' });
    fireEvent.click(refreshBtn);

    await waitFor(() => {
      expect(rebuildMock).toHaveBeenCalledWith('tenant-42');
      expect(routerRefresh).toHaveBeenCalled();
    });

    unmount();

    // Manager can add companies but cannot refresh/rebuild the map
    renderWithIntl(
      <EcosystemContent
        tenantId="tenant-42"
        graph={sampleGraph}
        pilotMode={false}
        currentRole="MANAGER"
      />,
    );

    expect(screen.getByRole('button', { name: 'Add company' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Refresh map' })).not.toBeInTheDocument();
  });

  it('localizes SVG node aria-labels in Arabic without hardcoded English employees text', () => {
    renderWithIntl(
      <EcosystemGraphCanvas
        graph={sampleGraph}
        selectedId="acc-1"
        comparedId="acc-2"
        filteredIds={new Set(sampleGraph.nodes.map((n) => n.id))}
        group="all"
        onSelect={vi.fn()}
        onCompareEdge={vi.fn()}
      />,
      'ar',
    );

    const riyadhNode = document.querySelector('[data-node="acc-1"]');
    expect(riyadhNode).toBeTruthy();
    const label = riyadhNode?.getAttribute('aria-label') ?? '';
    expect(label).toContain('Riyadh Pay');
    expect(label).toContain('موظف');
    expect(label).not.toContain('employees');
  });
});

describe('the map from the keyboard', () => {
  const canvas = (onSelect = vi.fn()) => {
    renderWithIntl(
      <EcosystemGraphCanvas
        graph={sampleGraph}
        selectedId="acc-1"
        comparedId="acc-2"
        filteredIds={new Set(sampleGraph.nodes.map((n) => n.id))}
        group="all"
        onSelect={onSelect}
        onCompareEdge={vi.fn()}
      />,
    );
    return { map: screen.getByRole('group', { name: 'Company ecosystem map' }), onSelect };
  };
  const focused = () => document.activeElement?.getAttribute('data-node');

  it('has one tab stop, and arrow keys that move between companies', () => {
    const { map, onSelect } = canvas();
    const stops = map.querySelectorAll<SVGElement>('[tabindex="0"]');
    expect(stops).toHaveLength(1);
    expect(stops[0]).toHaveAttribute('data-node', 'acc-1');

    stops[0]!.focus();
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowRight' });
    expect(focused()).toBe('acc-2');
    expect(map.querySelectorAll('[tabindex="0"]')).toHaveLength(1);
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowDown' });
    expect(focused()).toBe('acc-3');
    fireEvent.keyDown(document.activeElement!, { key: 'Enter' });
    expect(onSelect).toHaveBeenCalledWith('acc-3');
  });

  it('reaches every company from any other', () => {
    const points = new Map(sampleGraph.nodes.map(({ id, x, y }) => [id, { x, y }]));
    const reached = new Set(['acc-4']);
    for (const id of reached) {
      for (const key of ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'] as const) {
        const next = companyInDirection(id, key, points);
        if (next) reached.add(next);
      }
    }
    expect(reached.size).toBe(4);
  });

  it('offers the same choice as a button in each directory row', () => {
    renderWithIntl(
      <EcosystemContent
        tenantId="tenant-1"
        graph={sampleGraph}
        pilotMode={false}
        currentRole="REVIEWER"
      />,
    );
    const button = within(screen.getByRole('table')).getByRole('button', { name: 'Dammam Cloud' });
    fireEvent.click(button);
    expect(button).toHaveAttribute('aria-pressed', 'true');
    expect(
      within(screen.getByRole('complementary')).getByRole('heading', { name: 'Dammam Cloud' }),
    ).toBeInTheDocument();
  });
});

describe('a crowded map', () => {
  const stage = { width: 700, height: 476 };
  const world = { width: 2200, height: 1496 };
  const nodes = Array.from({ length: 300 }, (_, i) => ({
    id: `c${i}`,
    name: `Company number ${i}`,
    radius: 25,
  }));
  const positions = new Map(
    nodes.map(({ id }, i) => [id, { x: 100 + (i % 20) * 105, y: 90 + Math.floor(i / 20) * 94 }]),
  );
  const area = { left: 0, top: 0, right: world.width, bottom: world.height };

  it('hides names that would cover each other, never the selected one', () => {
    const units = unitsPerPixel(wholeMap(world), world, stage);
    for (const zoom of [units, units / 2, units / 6]) {
      const labels = placeLabels(nodes, positions, area, zoom, new Set(['c299']));
      expect(labels.has('c299')).toBe(true);
      const boxes = nodes.flatMap(({ id, name }) => {
        const label = labels.get(id);
        if (!label) return [];
        const { x, y } = positions.get(id)!;
        const half = labelWidth(shortLabel(name)) / 2;
        const middle = x / zoom + label.dx;
        const at = y / zoom + label.dy;
        // Nothing is cut off by the edge of the map.
        expect(middle - half).toBeGreaterThanOrEqual(0);
        expect(middle + half).toBeLessThanOrEqual(world.width / zoom);
        expect(at + 11).toBeLessThanOrEqual(world.height / zoom);
        return [{ left: middle - half, right: middle + half, y: at }];
      });
      const clashes = boxes.flatMap((a, i) =>
        boxes
          .slice(i + 1)
          .filter((b) => Math.abs(a.y - b.y) < 22 && a.left < b.right && b.left < a.right),
      );
      expect(clashes).toEqual([]);
    }
  });

  it('keeps the point under the fingers in place while zooming', () => {
    const camera = { cx: 900, cy: 700, w: 1200 };
    const pointer = { x: 120, y: -60 };
    const under = (c: typeof camera) => {
      const units = unitsPerPixel(c, world, stage);
      return [c.cx + pointer.x * units, c.cy + pointer.y * units];
    };
    const [x, y] = under(zoomAt(camera, world, stage, 1.5, pointer));
    expect(x).toBeCloseTo(under(camera)[0]!);
    expect(y).toBeCloseTo(under(camera)[1]!);
  });

  it('frames the companies it is asked to show on any shape of screen', () => {
    const points = [
      { x: 400, y: 300 },
      { x: 900, y: 1000 },
    ];
    for (const screenSize of [stage, { width: 326, height: 340 }]) {
      const camera = frame(points, world, screenSize, 60);
      const units = unitsPerPixel(camera, world, screenSize);
      for (const { x, y } of points) {
        expect(Math.abs(x - camera.cx) / units).toBeLessThan(screenSize.width / 2);
        expect(Math.abs(y - camera.cy) / units).toBeLessThan(screenSize.height / 2);
      }
    }
  });

  it('lists the largest groups first and folds away the rest', () => {
    const groups = Array.from({ length: 14 }, (_, id) => ({
      id,
      label: id === 3 ? null : `Topic ${id}`,
      members: id < 2 ? 1 : id + 1,
      topTerms: [],
    }));
    renderWithIntl(
      <EcosystemContent
        tenantId="tenant-1"
        graph={{
          ...sampleGraph,
          groups,
          nodes: sampleGraph.nodes.map((node, i) => ({ ...node, group: i })),
        }}
        pilotMode={false}
        currentRole="OWNER"
      />,
    );
    const pills = () =>
      within(screen.getByRole('group', { name: 'Group' }))
        .getAllByRole('button')
        .map((button) => button.textContent);
    expect(pills()).toHaveLength(11);
    expect(pills()[1]).toBe('Topic 1314');
    expect(pills()).toContain('Not in a group2');

    fireEvent.click(screen.getByRole('button', { name: 'Show 4 more groups' }));
    expect(pills()).toContain('Group 44');
    fireEvent.click(screen.getByRole('button', { name: /Not in a group/ }));
    expect(screen.getAllByText('Showing 2 of 4')).toHaveLength(2);
  });
});

describe('colours and words', () => {
  it('gives initials at least 4.5:1 contrast on every group colour', () => {
    const luminance = (hex: string) => {
      const [r, g, b] = [1, 3, 5].map((at) => {
        const c = parseInt(hex.slice(at, at + 2), 16) / 255;
        return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
    };
    for (const { fill, ink } of GROUP_PALETTE) {
      const [dark, light] = [luminance(fill), luminance(ink)].sort((a, b) => a - b);
      expect((light! + 0.05) / (dark! + 0.05), `${ink} on ${fill}`).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('numbers a nameless group in the reader’s language', () => {
    const arabic = createTranslator({ locale: 'ar', messages: arMessages, namespace: 'ecosystem' });
    expect(groupName({ id: 2, label: null, members: 4 }, arabic)).toMatch(/^المجموعة/);
    expect(groupName({ id: 2, label: null, members: 1 }, arabic)).toBe('خارج المجموعات');
  });

  it('uses the Arabic form each count calls for', () => {
    const arabic = createTranslator({ locale: 'ar', messages: arMessages, namespace: 'ecosystem' });
    const employees = [0, 1, 2, 3, 11, 100].map((count) => arabic('employees', { count }));
    expect(new Set(employees.map((text) => text.replace(/[\d٠-٩]+/g, '').trim())).size).toBe(6);
    expect(employees[1]).toBe('موظف واحد');
    expect(employees[2]).toBe('موظفان');
  });
});

describe('editing and archiving a company', () => {
  const account: EcosystemAccount = {
    id: 'acc-1',
    name: 'Riyadh Pay',
    domains: ['riyadhpay.example'],
    headcount: 420,
    hqCity: 'Riyadh',
    hqCountry: 'Saudi Arabia',
    parentName: null,
    revenue: null,
    technologies: ['Snowflake'],
    keywords: ['payments'],
    industryCodes: [],
    lists: ['Smith, Jones & Co'],
    source: 'MANUAL',
    status: 'ACTIVE',
    version: 7,
    updatedAt: '2026-11-20T12:00:00.000Z',
  };
  const conflict = (reason: string, message: string) =>
    new ApiError({ code: 'CONFLICT', message, reason, correlation_id: 'x', retryable: false });

  it('sends only what was changed, with the version that was read', async () => {
    updateMock.mockResolvedValue({ account: { id: 'acc-1' } });
    renderWithIntl(<CompanyActions tenantId="tenant-1" company={account} />);
    fireEvent.click(screen.getByRole('button', { name: 'Edit company' }));
    fireEvent.change(screen.getByLabelText('Team size'), { target: { value: '١٬٢٠٠' } });
    fireEvent.change(screen.getByLabelText('HQ city'), { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(routerRefresh).toHaveBeenCalled());

    const [tenantId, id, body] = updateMock.mock.calls[0]!;
    expect([tenantId, id]).toEqual(['tenant-1', 'acc-1']);
    expect(JSON.parse(JSON.stringify(body))).toEqual({ version: 7, headcount: 1200, hqCity: null });
  });

  it('keeps what was typed when the domain is taken, and says so on that field', async () => {
    updateMock.mockRejectedValue(
      conflict('ecosystem.domainTaken', 'Another company on the map already uses other.example.'),
    );
    renderWithIntl(<CompanyActions tenantId="tenant-1" company={account} />);
    fireEvent.click(screen.getByRole('button', { name: 'Edit company' }));
    const domain = screen.getByLabelText('Website domain');
    fireEvent.change(domain, { target: { value: 'other.example' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(domain).toHaveAccessibleDescription(/already uses other.example/));
    expect(domain).toHaveValue('other.example');
  });

  it('refuses a blank name before asking the API', () => {
    renderWithIntl(<CompanyActions tenantId="tenant-1" company={account} />);
    fireEvent.click(screen.getByRole('button', { name: 'Edit company' }));
    fireEvent.change(screen.getByLabelText(/Company name/), { target: { value: '   ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(screen.getByText('Enter the company name.')).toBeInTheDocument();
    expect(updateMock).not.toHaveBeenCalled();
  });

  it('asks before archiving, and explains a refusal in Arabic', async () => {
    getAccountMock.mockResolvedValue({ account });
    updateMock.mockRejectedValue(conflict('ecosystem.accountChanged', 'Someone else changed it.'));
    renderWithIntl(<CompanyActions tenantId="tenant-1" company={{ id: 'acc-1' }} />, 'ar');
    fireEvent.click(screen.getByRole('button', { name: 'أرشفة' }));
    const dialog = await screen.findByRole('dialog');
    expect(updateMock).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole('button', { name: 'أرشفة الشركة' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('عدّل شخص آخر');
    expect(updateMock).toHaveBeenCalledWith('tenant-1', 'acc-1', {
      version: 7,
      status: 'ARCHIVED',
    });
  });

  it('is offered to those who may write, with the archived list to restore from', () => {
    const page = (role: 'MANAGER' | 'REVIEWER') =>
      renderWithIntl(
        <EcosystemContent
          tenantId="tenant-1"
          graph={sampleGraph}
          archived={[
            { id: 'old', name: 'Old Co', domains: [], version: 2, updatedAt: account.updatedAt },
          ]}
          pilotMode={false}
          currentRole={role}
        />,
      );
    const { unmount } = page('MANAGER');
    expect(screen.getByRole('button', { name: 'Edit company' })).toBeInTheDocument();
    expect(screen.getByText('Archived companies (1)')).toBeInTheDocument();
    unmount();
    page('REVIEWER');
    expect(screen.queryByRole('button', { name: 'Edit company' })).not.toBeInTheDocument();
    expect(screen.queryByText('Archived companies (1)')).not.toBeInTheDocument();
  });
});

it('offers another try when the map does not load', () => {
  renderWithIntl(<EcosystemLoadError />);
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
  expect(routerRefresh).toHaveBeenCalledTimes(1);
});

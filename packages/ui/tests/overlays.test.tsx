import { useState, type ReactNode } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {
  Button,
  DataTable,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
  DirectionProvider,
  ErrorState,
  ForbiddenState,
  FormField,
  Input,
  LoadingState,
  SearchInput,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  TableSkeleton,
  ToastProvider,
  UiLabelsProvider,
  useToast,
  type UiLabels,
} from '../src';

const arabic: UiLabels = {
  clearSearch: 'مسح البحث',
  close: 'إغلاق',
  dismissToast: 'إخفاء الإشعار',
  errorDescription: 'لم يكتمل الطلب.',
  errorTitle: 'حدث خطأ',
  forbiddenDescription: 'اطلب الصلاحية.',
  forbiddenTitle: 'لا تملك صلاحية',
  loading: 'جارٍ التحميل…',
  loadingTable: 'جارٍ تحميل الجدول',
  noRecords: 'لا توجد سجلات',
  notification: 'إشعار',
  notifications: (hotkey) => `الإشعارات (${hotkey})`,
  optional: '(اختياري)',
  primaryNavigation: 'التنقل الرئيسي',
  showMore: (remaining) => `عرض المزيد (${remaining})`,
  toggleNavigation: 'القائمة',
  toggleSidebar: 'القائمة الجانبية',
};

function ArabicPage({ children }: { children: ReactNode }) {
  return (
    <UiLabelsProvider labels={arabic}>
      <DirectionProvider dir="rtl">
        <ToastProvider>{children}</ToastProvider>
      </DirectionProvider>
    </UiLabelsProvider>
  );
}

beforeAll(() => {
  // jsdom has no layout, and Radix Select asks for these when it opens.
  Element.prototype.scrollIntoView = vi.fn();
  Element.prototype.hasPointerCapture = vi.fn(() => false);
  Element.prototype.releasePointerCapture = vi.fn();
});

afterEach(() => {
  cleanup();
  document.documentElement.removeAttribute('dir');
});

describe('Dialog', () => {
  const archive = (
    <Dialog>
      <DialogTrigger asChild>
        <Button>Archive</Button>
      </DialogTrigger>
      <DialogContent>
        <DialogTitle>Archive this partner?</DialogTitle>
        <DialogDescription>Its history stays.</DialogDescription>
        <Button>Confirm</Button>
      </DialogContent>
    </Dialog>
  );

  it('is named and described by its own title and description', async () => {
    render(archive);
    await userEvent.click(screen.getByRole('button', { name: 'Archive' }));
    const dialog = screen.getByRole('dialog', { name: 'Archive this partner?' });
    expect(dialog).toHaveAccessibleDescription('Its history stays.');
  });

  it('keeps Tab inside while open and returns focus on Escape', async () => {
    render(archive);
    const opener = screen.getByRole('button', { name: 'Archive' });
    await userEvent.click(opener);
    const dialog = screen.getByRole('dialog');
    for (let press = 0; press < 4; press++) {
      await userEvent.tab();
      expect(dialog).toContainElement(document.activeElement as HTMLElement);
    }
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(opener).toHaveFocus());
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('names its close button in the reader’s language, and lets a prop win', async () => {
    const dialog = (closeLabel?: string) => (
      <ArabicPage>
        <Dialog open>
          <DialogContent closeLabel={closeLabel} aria-describedby={undefined}>
            <DialogTitle>إضافة شريك</DialogTitle>
          </DialogContent>
        </Dialog>
      </ArabicPage>
    );
    const { rerender } = render(dialog());
    expect(await screen.findByRole('button', { name: 'إغلاق' })).toBeInTheDocument();
    rerender(dialog('إلغاء الإضافة'));
    expect(screen.getByRole('button', { name: 'إلغاء الإضافة' })).toBeInTheDocument();
  });
});

describe('Select', () => {
  function Owner({ onChange }: { onChange?: (value: string) => void }) {
    const [value, setValue] = useState('');
    return (
      <Select
        value={value}
        onValueChange={(next) => {
          setValue(next);
          onChange?.(next);
        }}
      >
        <SelectTrigger aria-label="Owner">
          <SelectValue placeholder="Choose" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="a">Riyadh Cloud Inc.</SelectItem>
          <SelectItem value="b">سلمى</SelectItem>
        </SelectContent>
      </Select>
    );
  }

  it('opens, moves and chooses by keyboard, then gives focus back', async () => {
    const onChange = vi.fn();
    render(<Owner onChange={onChange} />);
    const trigger = screen.getByRole('combobox', { name: 'Owner' });
    trigger.focus();
    await userEvent.keyboard('{Enter}');
    await waitFor(() =>
      expect(screen.getByRole('option', { name: 'Riyadh Cloud Inc.' })).toHaveFocus(),
    );
    await userEvent.keyboard('{ArrowDown}{Enter}');
    expect(onChange).toHaveBeenCalledExactlyOnceWith('b');
    await waitFor(() => expect(trigger).toHaveFocus());
    expect(trigger).toHaveTextContent('سلمى');
  });

  it('runs right-to-left in Arabic, with each name in its own direction', async () => {
    render(
      <ArabicPage>
        <Owner />
      </ArabicPage>,
    );
    const trigger = screen.getByRole('combobox');
    expect(trigger).toHaveAttribute('dir', 'rtl');
    trigger.focus();
    await userEvent.keyboard('{Enter}');
    expect(await screen.findByRole('listbox')).toHaveAttribute('dir', 'rtl');
    expect(screen.getByText('Riyadh Cloud Inc.').tagName).toBe('BDI');
  });
});

describe('Toast', () => {
  function Saver() {
    const { toast } = useToast();
    return (
      <Button onClick={() => toast({ title: 'Saved', description: 'Alpha was updated.' })}>
        Save
      </Button>
    );
  }

  it('shows the message, leaves focus where it was, and can be dismissed', async () => {
    render(
      <ToastProvider>
        <Saver />
      </ToastProvider>,
    );
    const save = screen.getByRole('button', { name: 'Save' });
    await userEvent.click(save);
    const region = screen.getByRole('region', { name: 'Notifications (F8)' });
    expect(within(region).getByText('Alpha was updated.')).toBeInTheDocument();
    expect(save).toHaveFocus();
    await userEvent.click(within(region).getByRole('button', { name: 'Dismiss' }));
    await waitFor(() => expect(within(region).queryByText('Saved')).toBeNull());
  });

  it('moves focus to the messages with F8', async () => {
    render(
      <ToastProvider>
        <Saver />
      </ToastProvider>,
    );
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    fireEvent.keyDown(document, { key: 'F8', code: 'F8' });
    expect(screen.getByRole('region')).toContainElement(document.activeElement as HTMLElement);
    expect(document.activeElement).not.toBe(document.body);
  });

  it('is named in Arabic and swipes towards the side it came from', async () => {
    document.documentElement.dir = 'rtl';
    render(
      <ArabicPage>
        <Saver />
      </ArabicPage>,
    );
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    const region = screen.getByRole('region', { name: 'الإشعارات (F8)' });
    expect(within(region).getByRole('button', { name: 'إخفاء الإشعار' })).toBeInTheDocument();
    expect(within(region).getByRole('listitem')).toHaveAttribute('data-swipe-direction', 'left');
  });
});

describe('UiLabelsProvider', () => {
  const everything = (
    <>
      <FormField id="notes" label="Notes" optional>
        <Input id="notes" />
      </FormField>
      <SearchInput value="alpha" onClear={() => {}} onChange={() => {}} />
      <TableSkeleton />
      <LoadingState />
      <ErrorState />
      <ForbiddenState />
      <DataTable columns={[{ key: 'name', header: 'الاسم' }]} data={[]} getRowId={() => ''} />
      <DataTable
        columns={[{ key: 'name', header: 'الاسم' }]}
        data={[{ name: 'أ' }, { name: 'ب' }]}
        getRowId={(row) => row.name}
        pageSize={1}
      />
    </>
  );

  it('translates every default at once', () => {
    const { container } = render(<ArabicPage>{everything}</ArabicPage>);
    expect(screen.getByText('(اختياري)')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'مسح البحث' })).toBeInTheDocument();
    expect(screen.getByRole('status', { name: 'جارٍ تحميل الجدول' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'عرض المزيد (1)' })).toBeInTheDocument();
    const spoken = [
      container.textContent,
      ...[...container.querySelectorAll('[aria-label]')].map((el) => el.getAttribute('aria-label')),
    ].join(' ');
    expect(spoken.replace(/Notes|F8/g, '')).not.toMatch(/[a-z]/i);
  });

  it('falls back to English without a provider', () => {
    render(everything);
    expect(screen.getByText('(optional)')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Clear search' })).toBeInTheDocument();
    expect(screen.getByText('No records yet')).toBeInTheDocument();
  });
});

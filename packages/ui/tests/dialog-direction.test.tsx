import { useState } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {
  Button,
  Dialog,
  DialogContent,
  DialogTitle,
  DirectionProvider,
  Select,
  SelectTrigger,
  SelectValue,
} from '../src';

afterEach(cleanup);

/** The way pages open dialogs: from state, unmounted while closed, with no DialogTrigger. */
function Page() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button onClick={() => setOpen(true)}>New partner</Button>
      {open && (
        <Dialog open onOpenChange={setOpen}>
          <DialogContent aria-describedby={undefined}>
            <DialogTitle>Add a partner</DialogTitle>
          </DialogContent>
        </Dialog>
      )}
    </>
  );
}

describe('Dialog', () => {
  it('returns focus to the control that opened it', async () => {
    render(<Page />);
    const opener = screen.getByRole('button', { name: 'New partner' });
    opener.focus();
    await userEvent.keyboard('{Enter}');
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(opener).toHaveFocus());
  });
});

describe('Dialog with a field that takes focus itself', () => {
  function WithAutoFocus() {
    const [open, setOpen] = useState(false);
    return (
      <>
        <Button onClick={() => setOpen(true)}>Add a company</Button>
        {open && (
          <Dialog open onOpenChange={setOpen}>
            <DialogContent aria-describedby={undefined}>
              <DialogTitle>Add a company</DialogTitle>
              <input aria-label="Name" autoFocus />
            </DialogContent>
          </Dialog>
        )}
      </>
    );
  }

  it('still returns focus to the control that opened it', async () => {
    render(<WithAutoFocus />);
    const opener = screen.getByRole('button', { name: 'Add a company' });
    opener.focus();
    await userEvent.keyboard('{Enter}');
    expect(await screen.findByLabelText('Name')).toHaveFocus();
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(opener).toHaveFocus());
  });
});

describe('DirectionProvider', () => {
  it('lays Select out right-to-left in an Arabic page', () => {
    render(
      <DirectionProvider dir="rtl">
        <Select>
          <SelectTrigger aria-label="المالك">
            <SelectValue />
          </SelectTrigger>
        </Select>
      </DirectionProvider>,
    );
    expect(screen.getByRole('combobox')).toHaveAttribute('dir', 'rtl');
  });
});

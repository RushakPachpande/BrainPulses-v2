import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { recordOpenSuppressed } from '@/components/record-open';
import { RowActions } from '@/components/row-actions';

describe('row actions', () => {
  it('opens one menu that lists the labels, with delete marked destructive', async () => {
    const user = userEvent.setup();
    const onRemove = vi.fn();
    render(
      <RowActions
        presentation="menu"
        view={{ onClick: () => undefined }}
        edit={{ onClick: () => undefined }}
        remove={{ onClick: onRemove }}
      />,
    );
    expect(screen.getAllByRole('button')).toHaveLength(1);
    expect(screen.queryByRole('button', { name: 'View' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Actions' }));
    expect(await screen.findByRole('menuitem', { name: 'View' })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: 'Edit' })).toBeInTheDocument();
    const remove = screen.getByRole('menuitem', { name: 'Delete' });
    expect(remove).toHaveAttribute('data-variant', 'destructive');
    await user.click(remove);
    expect(onRemove).toHaveBeenCalledOnce();
    expect(recordOpenSuppressed()).toBe(true);
  });

  it('keeps a single action as a button', () => {
    render(<RowActions presentation="menu" view={{ onClick: () => undefined }} />);
    expect(screen.getByRole('button', { name: 'View' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Actions' })).not.toBeInTheDocument();
  });

  it('renders each label as its own button', () => {
    render(
      <RowActions
        presentation="buttons"
        view={{ onClick: () => undefined }}
        edit={{ onClick: () => undefined }}
        remove={{ onClick: () => undefined }}
      />,
    );
    expect(screen.getByRole('button', { name: 'View' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Edit' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Delete' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Actions' })).not.toBeInTheDocument();
  });
});

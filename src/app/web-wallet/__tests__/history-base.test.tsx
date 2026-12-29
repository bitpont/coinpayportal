/**
 * @vitest-environment jsdom
 */

import { beforeEach, expect, it, vi } from 'vitest';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import HistoryPage from '../history/page';

const wallet = {
  getTransactions: vi.fn(),
  syncHistory: vi.fn(),
};
vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn() }) }));
vi.mock('@/components/web-wallet/WalletContext', () => ({
  useWebWallet: () => ({ hasWallet: true, isUnlocked: true, isLoading: false, wallet }),
}));
vi.mock('@/components/web-wallet/WalletHeader', () => ({ WalletHeader: () => null }));

beforeEach(() => {
  wallet.getTransactions.mockReset().mockResolvedValue({ transactions: [], total: 43 });
  wallet.syncHistory.mockReset().mockResolvedValue({ newTransactions: 0 });
});

async function selectBase(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole('button', { name: 'Filters' }));
  const base = screen.getByRole('option', { name: 'USDC (Base)' });
  await user.selectOptions(base.closest('select')!, base);
}

it('filters history and syncs USDC on Base without retaining the prior page', async () => {
  const user = userEvent.setup();
  render(<HistoryPage />);
  await user.click(await screen.findByRole('button', { name: '2' }));
  expect(wallet.getTransactions).toHaveBeenLastCalledWith({ limit: 20, offset: 20 });
  await selectBase(user);
  const firstPage = { chain: 'USDC_BASE', limit: 20, offset: 0 };
  expect(wallet.getTransactions).toHaveBeenLastCalledWith(firstPage);
  wallet.getTransactions.mockClear();
  await user.click(screen.getByRole('button', { name: 'Sync' }));
  expect(wallet.syncHistory).toHaveBeenCalledWith('USDC_BASE');
  await waitFor(() => expect(wallet.getTransactions).toHaveBeenLastCalledWith(firstPage));
  await user.click(screen.getByRole('button', { name: 'Clear Filters' }));
  expect(wallet.getTransactions).toHaveBeenLastCalledWith({ limit: 20, offset: 0 });
});

const received = {
  id: 'deposit', chain: 'USDC_BASE', amount: '12.5', direction: 'incoming',
  status: 'confirmed', createdAt: '2026-01-31T00:00:00Z',
};

it.each(['success', 'failure'])('ignores a late All Chains %s after switching to Base', async (outcome) => {
  const user = userEvent.setup();
  let finishAll!: () => void;
  wallet.getTransactions.mockReturnValueOnce(new Promise((resolve, reject) => {
    finishAll = () => outcome === 'failure'
      ? reject(new Error('Old request failed'))
      : resolve({ transactions: [], total: 43 });
  })).mockResolvedValueOnce({ transactions: [received], total: 1 });
  render(<HistoryPage />);
  await selectBase(user);
  expect(await screen.findByText('USDC BASE')).toBeInTheDocument();

  await act(async () => { finishAll(); });
  expect(screen.getByText('USDC BASE')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: '2' })).toBeNull();
});

it('does not reload an old filter when a previous Sync finishes', async () => {
  const user = userEvent.setup();
  let finishSync!: () => void;
  wallet.syncHistory.mockReturnValueOnce(new Promise(resolve => {
    finishSync = () => resolve({ newTransactions: 0 });
  }));
  render(<HistoryPage />);
  await user.click(await screen.findByRole('button', { name: 'Sync' }));
  await selectBase(user);
  expect(wallet.getTransactions).toHaveBeenLastCalledWith({
    chain: 'USDC_BASE', limit: 20, offset: 0,
  });
  wallet.getTransactions.mockClear();

  await act(async () => { finishSync(); });
  expect(wallet.getTransactions).not.toHaveBeenCalled();
  expect(screen.getByRole('button', { name: 'Sync' })).toBeEnabled();
});

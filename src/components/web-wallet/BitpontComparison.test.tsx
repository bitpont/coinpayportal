// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SwapForm } from './SwapForm';

const wallet = vi.hoisted(() => ({ getExchangeQuotes: vi.fn(), createExchangeOrder: vi.fn() }));
vi.mock('./WalletContext', () => ({ useWebWallet: () => ({ wallet }) }));

function enterPair() {
  render(<SwapForm walletId="test" addresses={{}} />);
  const [from, to] = screen.getAllByRole('combobox');
  fireEvent.change(from, { target: { value: 'SOL' } });
  fireEvent.change(to, { target: { value: 'USDC_SOL' } });
  fireEvent.change(screen.getByRole('textbox'), { target: { value: '1' } });
}

const normal = { quotes: [], unavailable: [], disclosure: '', bitpontAvailable: true };
const estimate = () => ({
  ...normal, bitpontReview: { expected: '61.01535', minimum: '60.710274',
    fee: '0.245041', feeSymbol: 'USDC', expiresAt: Date.now() + 20000 },
});

describe('Bitpont in the Swap form', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false })));
    wallet.getExchangeQuotes.mockReset();
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('can compare even without a native route, only on request, and expires the link', async () => {
    wallet.getExchangeQuotes.mockResolvedValueOnce(normal).mockImplementationOnce(estimate);
    enterPair();
    await act(() => vi.advanceTimersByTimeAsync(500));
    expect(wallet.getExchangeQuotes.mock.calls).toEqual([[{ from: 'SOL', to: 'USDC_SOL', amount: '1' }]]);
    expect(screen.queryByRole('link')).toBeNull();
    await act(async () => { fireEvent.click(screen.getByText('Compare on Bitpont')); });
    expect(wallet.getExchangeQuotes).toHaveBeenLastCalledWith({
      from: 'SOL', to: 'USDC_SOL', amount: '1', bitpontReview: true,
    });
    expect(screen.getByRole('link').getAttribute('href')).toBe('https://www.bitpont.com/swap/sol/usdc/#swap-workspace');
    expect(screen.getByText(/0.245041 USDC/)).toBeTruthy();
    expect((screen.getByText('Continue') as HTMLButtonElement).disabled).toBe(true);
    await act(() => vi.advanceTimersByTimeAsync(20001));
    expect(screen.queryByRole('link')).toBeNull();
    expect(wallet.createExchangeOrder).not.toHaveBeenCalled();
  });

  it('keeps the existing native route and discards a late result after editing the amount', async () => {
    let finish!: (value: ReturnType<typeof estimate>) => void;
    wallet.getExchangeQuotes.mockResolvedValueOnce({ ...normal, quotes: [{
      provider: 'changenow', id: 'existing', from: 'SOL', to: 'USDC_SOL', amountIn: '1',
      expectedAmountOut: '60', warnings: [], verification: 'none',
    }] }).mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
    enterPair();
    await act(() => vi.advanceTimersByTimeAsync(500));
    fireEvent.click(screen.getByText('Compare on Bitpont'));
    expect((screen.getByText('Continue') as HTMLButtonElement).disabled).toBe(false);
    fireEvent.change(screen.getByRole('textbox'), { target: { value: '2' } });
    await act(async () => { finish(estimate()); });
    expect(screen.queryByRole('link')).toBeNull();
    expect(screen.queryByText('Compare on Bitpont')).toBeNull();
  });
});

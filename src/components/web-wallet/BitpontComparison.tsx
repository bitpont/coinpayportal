'use client';

import { useEffect, useState } from 'react';
import type { BitpontReview } from '@/lib/exchange/bitpont';

const symbols = new Map([['SOL', 'SOL'], ['USDC_SOL', 'USDC'], ['USDT_SOL', 'USDT']]);

interface Props {
  from: string;
  to: string;
  amount: string;
  request: () => Promise<BitpontReview | undefined>;
}

// Mounted with a fresh key for every change of pair or amount in SwapForm.
export function BitpontComparison({ from, to, amount, request }: Props) {
  const [quote, setQuote] = useState<BitpontReview>();
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState('');
  function expire() {
    setQuote(undefined);
    setMessage('Quote expired. Compare again for a new estimate.');
  }

  useEffect(() => {
    if (!quote) return;
    const timer = setTimeout(expire, Math.max(0, quote.expiresAt - Date.now()));
    return () => clearTimeout(timer);
  }, [quote]);

  const source = symbols.get(from);
  const target = symbols.get(to);
  if (!source || !target || source === target) return null;
  const url = `https://www.bitpont.com/swap/${source.toLowerCase()}/${target.toLowerCase()}/#swap-workspace`;

  async function compare() {
    setMessage('');
    setLoading(true);
    try {
      const result = await request();
      if (result && result.expiresAt > Date.now()) setQuote(result);
      else expire();
    } catch {
      setMessage('Bitpont comparison unavailable. Try again later.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <section aria-label="External Solana swap" className="space-y-2 rounded-xl border border-gray-700 p-4 text-sm">
      {quote ? (
        <>
          <p>Bitpont · Jupiter on Solana</p>
          <p>{amount} {source} → ≈ {quote.expected} {target}</p>
          <p className="text-xs text-gray-400">
            Minimum {quote.minimum} {target} at 0.50% slippage.
            Bitpont fee included (0.40%): {quote.fee} {quote.feeSymbol}. Network fees extra.
          </p>
          <p className="text-xs text-gray-400">
            Separate swap with a compatible Solana wallet. Re-enter the amount, check the new price and sign on Bitpont.
            No CoinPay order is created.
          </p>
          <a href={url} target="_blank" rel="noopener noreferrer" className="inline-block text-purple-300 underline"
            onClick={(event) => {
              if (quote.expiresAt <= Date.now()) {
                event.preventDefault();
                expire();
              }
            }}>
            Review swap on Bitpont ↗
          </a>
        </>
      ) : (
        <>
          <button type="button" onClick={compare} disabled={loading} className="text-purple-300 hover:underline">
            {loading ? 'Checking Bitpont…' : 'Compare on Bitpont'}
          </button>
          <p className="text-xs text-gray-400">
            Shares the Solana pair and amount with Bitpont for a separate, fee-bearing swap.
          </p>
        </>
      )}
      <p role="status" className="text-xs text-gray-400">{message}</p>
    </section>
  );
}

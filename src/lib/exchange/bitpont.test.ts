import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { canReviewBitpont, reviewBitpont } from './bitpont';
import type { ExchangeQuoteRequest } from './types';

const req: ExchangeQuoteRequest = { from: 'SOL', to: 'USDC_SOL', amount: '1' };
const sol = 'So11111111111111111111111111111111111111112';
const usdc = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
function sample() {
  return {
    resource: 'agent.swapNetworkQuote', state: 'available', servedAt: Date.now(),
    data: {
      network: 'solana', workspace: '/swap/sol/usdc/', amountBaseUnits: '1000000000', operation: 'solQuote',
      quote: {
        inputMint: sol, outputMint: usdc, amount: '1000000000', slippageBps: 50,
        outAmount: '61015350', minOut: '60710274', feeReady: true, submitted: false,
        fee: {
          mint: usdc, account: '3jxYbKdyyVvnucTBMnUEXGiK6BCJvFHuDUcJx9qUCptA',
          recipient: 'Dy1rNjNSqYNtdCj2YqKFLp4uytBXEUW712PGatynn74H',
          collectionAccountState: 'ready', bps: 40, feeBps: 40, amount: '245041', side: 'output',
        },
      },
    },
  };
}

describe('external Solana comparison', () => {
  const post = vi.fn();
  beforeEach(() => {
    vi.stubEnv('EXCHANGE_ENGINE_ENABLED', 'true');
    vi.stubEnv('EXCHANGE_BITPONT_REVIEW', 'true');
    vi.stubGlobal('fetch', post.mockReset());
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('allows exactly the directed Solana pairs and rejects fractional base units', () => {
    const assets = ['SOL', 'USDT_SOL', 'USDC_SOL', 'USDC_ETH', 'USDT_POL'] as const;
    for (const from of assets) for (const to of assets) {
      expect(canReviewBitpont({ ...req, from, to })).toBe(
        from !== to && assets.indexOf(from) < 3 && assets.indexOf(to) < 3);
    }
    expect(canReviewBitpont({ ...req, amount: '1.0000000001' })).toBe(false);
    expect(canReviewBitpont({ ...req, amount: '18446744073.709551616' })).toBe(false);
  });

  it.each([
    ['EXCHANGE_ENGINE_ENABLED', 'false'], ['EXCHANGE_BITPONT_REVIEW', ''],
    ['EXCHANGE_DISABLED_PROVIDERS', 'nanswap, Bitpont'], ['EXCHANGE_DISABLED_ASSETS', 'USDC_SOL'],
    ['EXCHANGE_BLOCKED_COUNTRIES', 'XX'],
  ])('checks %s again before fetching', async (key, value) => {
    vi.stubEnv(key, value);
    await expect(reviewBitpont({ ...req, country: 'XX' })).rejects.toMatchObject({ status: 403 });
    expect(post).not.toHaveBeenCalled();
  });

  it('sends only market inputs and returns net output, minimum and included fee', async () => {
    post.mockResolvedValue(Response.json(sample()));
    const result = await reviewBitpont({ ...req, country: 'RO', destinationAddress: 'private', refundAddress: 'private' });
    expect(post).toHaveBeenCalledTimes(1);
    const [url, init] = post.mock.calls[0];
    expect(url).toBe('https://www.bitpont.com/api/v1/agent/swap/network-quote');
    expect(JSON.parse(init.body)).toEqual({ network: 'solana', from: sol, to: usdc, slippageBps: 50, amount: '1' });
    expect(result).toEqual({ expected: '61.01535', minimum: '60.710274', fee: '0.245041',
      feeSymbol: 'USDC', expiresAt: expect.any(Number) });
  });

  it('rejects stale, mismatched and uncollectible quotes', async () => {
    const edits: Array<(r: ReturnType<typeof sample>) => void> = [
      r => { r.servedAt -= 21000; },
      r => { r.data.workspace = 'https://example.org/'; },
      r => { r.data.quote.inputMint = usdc; },
      r => { r.data.quote.amount = '1'; },
      r => { r.data.quote.feeReady = false; },
      r => { r.data.quote.fee.account = sol; },
      r => { r.data.quote.fee.amount = '1'; },
      r => { r.data.quote.fee.bps = 41; },
      r => { r.data.quote.minOut = '99'; },
      r => { r.data.quote.submitted = true; },
    ];
    for (const edit of edits) {
      const row = sample();
      edit(row);
      post.mockResolvedValueOnce(Response.json(row));
      await expect(reviewBitpont(req)).rejects.toMatchObject({ code: 'provider_unavailable' });
    }
  });
});

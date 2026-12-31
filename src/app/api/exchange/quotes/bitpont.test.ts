import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { POST } from './route';
import { quoteAndStore } from '@/lib/exchange/orders';

vi.mock('@/lib/web-wallet/rate-limit', () => ({ checkRateLimitAsync: vi.fn(async () => ({ allowed: true })) }));
vi.mock('@/lib/exchange/orders', async importOriginal => ({
  ...await importOriginal<typeof import('@/lib/exchange/orders')>(),
  quoteAndStore: vi.fn(async () => ({ requestId: 'native', quotes: [], unavailable: [] })),
}));

function post(body: Record<string, unknown>) {
  return POST(new NextRequest('https://example.org/api/exchange/quotes', {
    method: 'POST', body: JSON.stringify(body),
  }));
}

describe('Bitpont comparison API', () => {
  const request = { from: 'SOL', to: 'USDC_SOL', amount: '1' };
  beforeEach(() => {
    vi.stubEnv('EXCHANGE_ENGINE_ENABLED', 'true');
    vi.stubEnv('EXCHANGE_BITPONT_REVIEW', 'true');
    vi.clearAllMocks();
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('only advertises an available comparison, without contacting Bitpont', async () => {
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    const result = await (await post(request)).json();
    expect(result.data).toMatchObject({ bitpontAvailable: true, requestId: 'native' });
    vi.stubEnv('EXCHANGE_BITPONT_REVIEW', '');
    expect((await (await post(request)).json()).data.bitpontAvailable).toBeUndefined();
    expect(fetch).not.toHaveBeenCalled();
  });

  it('preserves the engine and internal wallet gates for direct calls', async () => {
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    for (const mode of ['internal', 'false']) {
      vi.stubEnv('EXCHANGE_ENGINE_ENABLED', mode);
      expect((await post({ ...request, bitpontReview: true })).status).toBe(503);
    }
    expect(fetch).not.toHaveBeenCalled();
    expect(quoteAndStore).not.toHaveBeenCalled();
  });

  it.runIf(process.env.BITPONT_LIVE_TEST === 'true')('checks all six live markets without placing orders', async () => {
    const assets = ['SOL', 'USDC_SOL', 'USDT_SOL'];
    for (const from of assets) for (const to of assets) {
      if (from === to) continue;
      const response = await post({ from, to, amount: from === 'SOL' ? '1' : '50', bitpontReview: true });
      const { data } = await response.json();
      expect(response.status, `${from} → ${to}`).toBe(200);
      expect(data.quotes).toEqual([]);
      expect(data.bitpontReview.expiresAt).toBeGreaterThan(Date.now());
      expect(Number(data.bitpontReview.fee)).toBeGreaterThan(0);
    }
    expect(quoteAndStore).not.toHaveBeenCalled();
  }, 40000);
});

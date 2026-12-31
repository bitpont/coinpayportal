import { fromBaseUnits, toBaseUnits } from './decimal';
import { evaluatePolicy, isProviderEnabled } from './policy';
import { ExchangeError, type ExchangeQuoteRequest } from './types';

// A separate Solana swap on Bitpont. Never turn this into a deposit address,
// an ExchangeQuote with an order id, or a CoinPay fee transfer.
const tokens = {
  SOL: {
    symbol: 'SOL', decimals: 9, mint: 'So11111111111111111111111111111111111111112',
    collector: 'B3HiHN6tDz2frTVYCn29fcS8n1qV1jmR3Q27PPhvqrzh',
  },
  USDC_SOL: {
    symbol: 'USDC', decimals: 6, mint: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
    collector: '3jxYbKdyyVvnucTBMnUEXGiK6BCJvFHuDUcJx9qUCptA',
  },
  USDT_SOL: {
    symbol: 'USDT', decimals: 6, mint: 'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB',
    collector: '8q8gzXCvY6des5nJitf44W7hNuWeWSrB7eGo9H293e2X',
  },
} as const;

export interface BitpontReview {
  expected: string;
  minimum: string;
  fee: string;
  feeSymbol: string;
  expiresAt: number;
}

function market({ from, to, country, amount }: ExchangeQuoteRequest) {
  if (process.env.EXCHANGE_BITPONT_REVIEW !== 'true' || !isProviderEnabled('bitpont') ||
      from === to || !Object.hasOwn(tokens, from) || !Object.hasOwn(tokens, to) ||
      !evaluatePolicy({ rail: 'crypto_crypto', from, to, country }).allow) return null;
  const source = tokens[from as keyof typeof tokens];
  const target = tokens[to as keyof typeof tokens];
  // The decimal helper truncates. Refuse sub-unit precision instead.
  if (amount.length > 40 || /[1-9]/.test(amount.split('.')[1]?.slice(source.decimals) ?? '')) return null;
  const units = toBaseUnits(amount, source.decimals);
  if (units <= 0n || units >= 1n << 64n) return null;
  return { source, target, units };
}

export function canReviewBitpont(req: ExchangeQuoteRequest) {
  return market(req) !== null;
}

function positiveUnits(value: unknown): value is string {
  return typeof value === 'string' && /^[1-9]\d{0,19}$/.test(value) && BigInt(value) < 1n << 64n;
}

export async function reviewBitpont(req: ExchangeQuoteRequest): Promise<BitpontReview> {
  const pair = market(req);
  if (!pair) throw new ExchangeError('Bitpont comparison unavailable', 'policy_denied', 403);
  const { source, target, units } = pair;
  const started = Date.now();
  try {
    const response = await fetch('https://www.bitpont.com/api/v1/agent/swap/network-quote', {
      method: 'POST', cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(5000),
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        network: 'solana', from: source.mint, to: target.mint,
        amount: fromBaseUnits(units, source.decimals), slippageBps: 50,
      }),
    });
    if (!response.ok) throw new Error();
    const result = await response.json();
    const data = result.data;
    const q = data.quote;
    const fee = q.fee;
    const token = fee.side === 'input' ? source : target;
    const expectedPath = `/swap/${source.symbol.toLowerCase()}/${target.symbol.toLowerCase()}/`;
    if (result.resource !== 'agent.swapNetworkQuote' || result.state !== 'available' ||
        !Number.isSafeInteger(result.servedAt) || result.servedAt > Date.now() + 5000 ||
        data.network !== 'solana' || data.operation !== 'solQuote' || data.workspace !== expectedPath ||
        data.amountBaseUnits !== units.toString() || q.amount !== data.amountBaseUnits ||
        q.inputMint !== source.mint || q.outputMint !== target.mint || q.slippageBps !== 50 ||
        q.submitted !== false || q.feeReady !== true || fee.collectionAccountState !== 'ready' ||
        fee.recipient !== 'Dy1rNjNSqYNtdCj2YqKFLp4uytBXEUW712PGatynn74H' ||
        fee.account !== token.collector || fee.mint !== token.mint ||
        !['input', 'output'].includes(fee.side) || fee.bps !== 40 || fee.feeBps !== 40 ||
        !positiveUnits(fee.amount) || !positiveUnits(q.outAmount) || !positiveUnits(q.minOut) ||
        (q.expiresAt != null && !Number.isSafeInteger(q.expiresAt))) throw new Error();

    const expiresAt = Math.min(started + 20000, result.servedAt + 20000, q.expiresAt ?? Infinity);
    const out = BigInt(q.outAmount);
    const feeDifference = BigInt(fee.amount) - out * 40n / 9960n;
    if (expiresAt <= Date.now() || BigInt(q.minOut) > out || BigInt(q.minOut) < out * 9950n / 10000n ||
        (fee.side === 'input' ? BigInt(fee.amount) !== units * 40n / 10000n :
          feeDifference < -1n || feeDifference > 1n)) throw new Error();

    return {
      expected: fromBaseUnits(out, target.decimals),
      minimum: fromBaseUnits(q.minOut, target.decimals),
      fee: fromBaseUnits(fee.amount, token.decimals),
      feeSymbol: token.symbol,
      expiresAt,
    };
  } catch {
    throw new ExchangeError('No fresh Bitpont quote available', 'provider_unavailable', 503);
  }
}

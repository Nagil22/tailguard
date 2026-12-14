import { describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { CoinGeckoClient } from '../src/coingecko.js';
import { evaluateGuard, GUARD } from '../src/guard.js';
import { JupiterClient, type JupQuote } from '../src/jupiter.js';
import * as f from './fixtures.js';

const WSOL = 'So11111111111111111111111111111111111111112';
const WALLET = 'Hnepfw1111111111111111111111111111111FJCxyn';

describe('evaluateGuard', () => {
  const base = { side: 'buy' as const, verdict: 'lower' as const, quotedOut: 100, expectedOut: 100, priceImpactPct: 0.1, solAfter: 1 };
  it('passes a fair quote on a low-risk token', () => {
    expect(evaluateGuard(base)).toMatchObject({ level: 'ok', overridable: false, gapPct: 0, reasons: [] });
  });
  it('warns at 2-10% below market and blocks beyond 10% (not overridable)', () => {
    expect(evaluateGuard({ ...base, quotedOut: 95 }).level).toBe('warn');
    const g = evaluateGuard({ ...base, quotedOut: 85 });
    expect(g.level).toBe('block');
    expect(g.overridable).toBe(false);
    expect(g.reasons[0].code).toBe('gap_block');
  });
  it('blocks buying a high-risk token but lets the user override knowingly', () => {
    const g = evaluateGuard({ ...base, verdict: 'high' });
    expect(g).toMatchObject({ level: 'block', overridable: true });
  });
  it('never blocks selling a high-risk token (getting out is protective)', () => {
    expect(evaluateGuard({ ...base, side: 'sell', verdict: 'high' }).level).toBe('ok');
  });
  it('blocks thin liquidity and too little SOL for fees', () => {
    expect(evaluateGuard({ ...base, priceImpactPct: 20 }).reasons.map((r) => r.code)).toContain('impact_block');
    const g = evaluateGuard({ ...base, solAfter: GUARD.minSolForFees / 2 });
    expect(g).toMatchObject({ level: 'block', overridable: false });
  });
  it('warns when there is no CoinGecko price to compare against', () => {
    expect(evaluateGuard({ ...base, expectedOut: null }).reasons[0].code).toBe('no_market_price');
  });
});

function setup(opts: { quoteOut: string; verdictInfo?: any; sol?: number; holdingRaw?: string; mintAuthority?: string | null }) {
  const calls: { swaps: number } = { swaps: 0 };
  const cgFetch = (async (url: string) => {
    const path = new URL(url).pathname.replace('/api/v3', '');
    if (path.includes('/token_price/')) return Response.json({ data: { attributes: { token_prices: { [WSOL]: '60', [f.ADDR]: '0.00002' } } } });
    if (path === '/simple/price') return Response.json({ 'usd-coin': { ngn: 1500 } });
    if (path.endsWith('/info')) return Response.json(opts.verdictInfo ?? f.goodInfo);
    if (path.endsWith('/pools')) return Response.json(f.goodPools);
    return new Response('{}', { status: 404 });
  }) as unknown as typeof fetch;
  const jupFetch = (async (url: string, init?: RequestInit) => {
    if (url.includes('/quote')) {
      const q: JupQuote = { inputMint: 'x', inAmount: '1', outputMint: 'y', outAmount: opts.quoteOut, otherAmountThreshold: opts.quoteOut, slippageBps: 100, priceImpactPct: '0.001', routePlan: [{ swapInfo: { label: 'Raydium' } }], contextSlot: 123 };
      return Response.json(q);
    }
    calls.swaps++;
    expect(JSON.parse(String(init?.body)).userPublicKey).toBe(WALLET);
    return Response.json({ swapTransaction: 'BASE64TX', lastValidBlockHeight: 999 });
  }) as unknown as typeof fetch;
  const app = buildApp(
    {
      cg: new CoinGeckoClient('k', 'https://pro-api.coingecko.com/api/v3', cgFetch),
      getMint: async () => ({ ...f.goodMint, mintAuthority: opts.mintAuthority ?? null }), // decimals 5
      getBalances: async () => ({ sol: opts.sol ?? 0.024, tokens: opts.holdingRaw ? [{ mint: f.ADDR, amount: 1, raw: opts.holdingRaw, decimals: 5 }] : [] }),
      now: () => f.NOW,
    },
    undefined,
    new JupiterClient(undefined, jupFetch),
  );
  return { app, calls };
}

describe('POST /v1/swap/prepare', () => {
  // 0.01 SOL at $60 = $0.60 -> at $0.00002 per token = 30,000 tokens = 3,000,000,000 base units (5 decimals)
  it('returns a checked quote and an unsigned transaction for a fair buy', async () => {
    const { app, calls } = setup({ quoteOut: '2990000000' }); // 29,900 tokens: 0.33% below market
    const r = await app.inject({ method: 'POST', url: '/v1/swap/prepare', payload: { wallet: WALLET, mint: f.ADDR, side: 'buy', solAmount: 0.01 } });
    expect(r.statusCode).toBe(200);
    const b = r.json();
    expect(b.receive.amount).toBeCloseTo(29_900);
    expect(b.market.expectedReceive).toBeCloseTo(30_000);
    expect(b.guard.level).toBe('ok');
    expect(b.guard.gapPct).toBeCloseTo(0.333, 2);
    expect(b.market.route).toEqual(['Raydium']);
    expect(b.transaction).toBe('BASE64TX');
    expect(b.contextSlot).toBe(123);
    expect(calls.swaps).toBe(1);
  });

  it('withholds the transaction when the quote is far below market', async () => {
    const { app, calls } = setup({ quoteOut: '2500000000' }); // 16.7% below
    const b = (await app.inject({ method: 'POST', url: '/v1/swap/prepare', payload: { wallet: WALLET, mint: f.ADDR, side: 'buy', solAmount: 0.01 } })).json();
    expect(b.guard.level).toBe('block');
    expect(b.transaction).toBeNull();
    expect(calls.swaps).toBe(0);
  });

  it('requires an explicit override to buy a high-risk token', async () => {
    const { app } = setup({ quoteOut: '3000000000', verdictInfo: f.rugInfo, mintAuthority: 'LiveAuthority111111111111111111111111111111' });
    const first = (await app.inject({ method: 'POST', url: '/v1/swap/prepare', payload: { wallet: WALLET, mint: f.ADDR, side: 'buy', solAmount: 0.01 } })).json();
    expect(first.verdict).toBe('high');
    expect(first.guard).toMatchObject({ level: 'block', overridable: true });
    expect(first.transaction).toBeNull();
    const second = (await app.inject({ method: 'POST', url: '/v1/swap/prepare', payload: { wallet: WALLET, mint: f.ADDR, side: 'buy', solAmount: 0.01, acknowledgeRisk: true } })).json();
    expect(second.transaction).toBe('BASE64TX');
  });

  it('sells an exact share of the holding in base units', async () => {
    const { app } = setup({ quoteOut: '4950000', holdingRaw: '3000000000' }); // sell 50% = 15,000 tokens = $0.30 = 0.005 SOL
    const b = (await app.inject({ method: 'POST', url: '/v1/swap/prepare', payload: { wallet: WALLET, mint: f.ADDR, side: 'sell', percent: 50 } })).json();
    expect(b.pay.amount).toBeCloseTo(15_000);
    expect(b.receive.amount).toBeCloseTo(0.00495);
    expect(b.market.expectedReceive).toBeCloseTo(0.005);
    expect(b.guard.level).toBe('ok');
  });

  it('rejects selling a token you do not hold, and bad input', async () => {
    const { app } = setup({ quoteOut: '1' });
    expect((await app.inject({ method: 'POST', url: '/v1/swap/prepare', payload: { wallet: WALLET, mint: f.ADDR, side: 'sell', percent: 50 } })).statusCode).toBe(400);
    expect((await app.inject({ method: 'POST', url: '/v1/swap/prepare', payload: { wallet: WALLET, mint: f.ADDR, side: 'buy', solAmount: -1 } })).statusCode).toBe(400);
    expect((await app.inject({ method: 'POST', url: '/v1/swap/prepare', payload: { wallet: WALLET, mint: WSOL, side: 'buy', solAmount: 0.01 } })).statusCode).toBe(400);
  });

  it('blocks a buy that would leave too little SOL for fees', async () => {
    const { app } = setup({ quoteOut: '2990000000', sol: 0.011 });
    const b = (await app.inject({ method: 'POST', url: '/v1/swap/prepare', payload: { wallet: WALLET, mint: f.ADDR, side: 'buy', solAmount: 0.01 } })).json();
    expect(b.guard.reasons.map((r: any) => r.code)).toContain('low_sol');
    expect(b.transaction).toBeNull();
  });
});

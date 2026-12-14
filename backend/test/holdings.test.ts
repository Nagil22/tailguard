import { describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { CoinGeckoClient } from '../src/coingecko.js';
import { getWalletBalances, mapLimit } from '../src/holdings.js';
import { MAX_CHECKED } from '../src/report.js';
import * as f from './fixtures.js';

const WSOL = 'So11111111111111111111111111111111111111112';
const UNPRICED = 'UnpricedMint1111111111111111111111111111111';
const WALLET = 'Hnepfw1111111111111111111111111111111FJCxyn';

/** Fake CoinGecko: prices WSOL and BONK; everything else 404 except BONK's token data. */
function cgFetch(): typeof fetch {
  return (async (url: string) => {
    const path = new URL(url).pathname.replace('/api/v3', '');
    if (path.includes('/token_price/')) {
      return Response.json({ data: { attributes: { token_prices: { [WSOL]: '60', [f.ADDR]: '0.00002' } } } });
    }
    if (path === '/simple/price') return Response.json({ 'usd-coin': { ngn: 1500 } });
    if (path.includes(f.ADDR)) {
      if (path.endsWith('/info')) return Response.json(f.goodInfo);
      if (path.endsWith('/pools')) return Response.json(f.goodPools);
      if (path.endsWith('/top_holders')) return Response.json(f.holders);
    }
    return new Response('{}', { status: 404 });
  }) as unknown as typeof fetch;
}

describe('wallet holdings', () => {
  it('values holdings, badges each token, and leaves unpriced ones visible', async () => {
    const cg = new CoinGeckoClient('k', 'https://pro-api.coingecko.com/api/v3', cgFetch());
    const app = buildApp({
      cg,
      getMint: async () => f.goodMint,
      getBalances: async () => ({ sol: 0.5, tokens: [{ mint: UNPRICED, amount: 1000 }, { mint: f.ADDR, amount: 1_000_000 }] }),
      now: () => f.NOW,
    });
    const res = await app.inject(`/v1/wallet/${WALLET}/holdings`);
    expect(res.statusCode).toBe(200);
    const b = res.json();
    expect(b.sol).toEqual({ amount: 0.5, priceUsd: 60, valueUsd: 30 });
    expect(b.holdings[0].mint).toBe(f.ADDR); // priced first
    expect(b.holdings[0].valueUsd).toBeCloseTo(20);
    expect(b.holdings[0].verdict).toBe('lower');
    expect(b.holdings[0].symbol).toBe('BONK');
    expect(b.holdings[1].mint).toBe(UNPRICED);
    expect(b.holdings[1].valueUsd).toBeNull();
    expect(b.holdings[1].verdict).toBe('caution'); // not indexed: explained, not hidden
    expect(b.totalUsd).toBeCloseTo(50);
    expect(b.unchecked).toBe(0);
    expect(b.attribution.text).toBe('Data provided by CoinGecko');
  });

  it(`risk-checks at most ${MAX_CHECKED} tokens`, async () => {
    const cg = new CoinGeckoClient('k', 'https://pro-api.coingecko.com/api/v3', cgFetch());
    const tokens = Array.from({ length: 20 }, (_, i) => ({ mint: `Mint${String(i).padStart(2, '0')}11111111111111111111111111111111111`.slice(0, 43), amount: 1 }));
    const app = buildApp({ cg, getMint: async () => f.goodMint, getBalances: async () => ({ sol: 0, tokens }), now: () => f.NOW });
    const b = (await app.inject(`/v1/wallet/${WALLET}/holdings`)).json();
    expect(b.holdings).toHaveLength(20);
    expect(b.unchecked).toBe(5);
    expect(b.holdings[19].verdict).toBeNull();
  });

  it('rejects invalid wallet addresses', async () => {
    const cg = new CoinGeckoClient('k', 'https://x/api/v3', cgFetch());
    const app = buildApp({ cg, getMint: async () => null, getBalances: async () => ({ sol: 0, tokens: [] }) });
    expect((await app.inject('/v1/wallet/nope/holdings')).statusCode).toBe(400);
  });
});

describe('getWalletBalances', () => {
  it('merges SPL and Token-2022 accounts by mint and drops empty ones', async () => {
    const acct = (mint: string, ui: string) => ({ account: { data: { parsed: { info: { mint, tokenAmount: { uiAmountString: ui, amount: String(Math.round(Number(ui) * 100)), decimals: 2 } } } } } });
    const fetchFn = (async (_u: string, init: RequestInit) => {
      const body = JSON.parse(String(init.body));
      const result =
        body.method === 'getBalance'
          ? { value: 2_500_000_000 }
          : body.params[1].programId.startsWith('Tokenkeg')
            ? { value: [acct('A', '1.5'), acct('A', '2'), acct('B', '0')] }
            : { value: [acct('C', '7')] };
      return Response.json({ jsonrpc: '2.0', id: 1, result });
    }) as unknown as typeof fetch;
    const r = await getWalletBalances('http://rpc', WALLET, fetchFn);
    expect(r.sol).toBe(2.5);
    expect(r.tokens).toEqual([
      { mint: 'A', amount: 3.5, raw: '350', decimals: 2 },
      { mint: 'C', amount: 7, raw: '700', decimals: 2 },
    ]);
  });

  it('mapLimit preserves order and respects the limit', async () => {
    let inFlight = 0;
    let peak = 0;
    const out = await mapLimit([1, 2, 3, 4, 5, 6], 2, async (n) => {
      inFlight++;
      peak = Math.max(peak, inFlight);
      await new Promise((r) => setTimeout(r, 5));
      inFlight--;
      return n * 10;
    });
    expect(out).toEqual([10, 20, 30, 40, 50, 60]);
    expect(peak).toBe(2);
  });
});

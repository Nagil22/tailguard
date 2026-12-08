import { describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { CoinGeckoClient, CoinGeckoError } from '../src/coingecko.js';
import { NotAMintError } from '../src/solana.js';
import * as f from './fixtures.js';

function fakeFetch(routes: Record<string, unknown>, seen: { headers?: any } = {}): typeof fetch {
  return (async (url: string, init?: RequestInit) => {
    seen.headers = init?.headers;
    const path = new URL(url).pathname.replace('/api/v3', '');
    const key = Object.keys(routes).find((k) => path.endsWith(k));
    if (!key) return new Response('{}', { status: 404 });
    return new Response(JSON.stringify(routes[key]), { status: 200 });
  }) as unknown as typeof fetch;
}

const routes = {
  '/info': f.goodInfo, '/pools': f.goodPools, '/top_holders': f.holders,
  [`/token_price/${f.ADDR}`]: f.prices, '/simple/price': { 'usd-coin': { ngn: 1500 } },
};

describe('HTTP API', () => {
  it('returns a full report with price in USD and NGN, and sends the key as a header', async () => {
    const seen: { headers?: any } = {};
    const cg = new CoinGeckoClient('test-key', 'https://pro-api.coingecko.com/api/v3', fakeFetch(routes, seen));
    const app = buildApp({ cg, getMint: async () => f.goodMint, now: () => f.NOW });
    const res = await app.inject(`/v1/token/${f.ADDR}/report`);
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.token.symbol).toBe('BONK');
    expect(body.price.usd).toBeCloseTo(0.0000231);
    expect(body.price.ngn).toBeCloseTo(0.0000231 * 1500);
    expect(body.verdict).toBe('lower');
    expect(body.topHolders[0].percentage).toBe(4.1);
    expect(body.unavailable).toEqual([]);
    expect(body.attribution.text).toBe('Data provided by CoinGecko');
    expect(seen.headers['x-cg-pro-api-key']).toBe('test-key');
  });

  it('rejects invalid addresses before calling CoinGecko', async () => {
    const cg = new CoinGeckoClient('k', 'https://x/api/v3', (() => { throw new Error('should not fetch'); }) as any);
    const app = buildApp({ cg, getMint: async () => null });
    expect((await app.inject('/v1/token/../../etc/report')).statusCode).toBe(404);
    expect((await app.inject('/v1/token/not-a-mint/report')).statusCode).toBe(400);
  });

  it('degrades gracefully and lists what was unavailable', async () => {
    const cg = new CoinGeckoClient('k', 'https://pro-api.coingecko.com/api/v3', fakeFetch({ '/info': f.goodInfo }));
    const app = buildApp({ cg, getMint: async () => { throw new Error('rpc down'); }, now: () => f.NOW });
    const body = (await app.inject(`/v1/token/${f.ADDR}/report`)).json();
    const sources = body.unavailable.map((u: any) => u.source);
    expect(sources).toEqual(expect.arrayContaining(['pools', 'on-chain mint', 'price']));
    expect(body.unavailable.find((u: any) => u.source === 'pools').reason).toBe('not_found');
    expect(body.unavailable.find((u: any) => u.source === 'on-chain mint').reason).toBe('error');
    expect(body.token.name).toBe('Bonk');
    expect(body.indexed).toBe(true);
  });

  it('explains tokens CoinGecko has not indexed instead of calling them high risk (the USDC case)', async () => {
    const cg = new CoinGeckoClient('k', 'https://pro-api.coingecko.com/api/v3', fakeFetch({ '/simple/price': { 'usd-coin': { ngn: 1500 } } }));
    const app = buildApp({ cg, getMint: async () => ({ ...f.goodMint, mintAuthority: 'Circle111111111111111111111111111111111111', freezeAuthority: 'Circle111111111111111111111111111111111111' }), now: () => f.NOW });
    const body = (await app.inject(`/v1/token/${f.ADDR}/report`)).json();
    expect(body.indexed).toBe(false);
    expect(body.checks.find((c: any) => c.id === 'liquidity').level).toBe('unknown');
    // Live mint/freeze authority is still a genuine on-chain finding and is reported.
    expect(body.checks.find((c: any) => c.id === 'mint_authority').level).toBe('danger');
    expect(body.verdict).toBe('high');
  });

  it('treats a known stablecoin issuer\'s authority as a caution (real USDC)', async () => {
    const USDC = 'EPjFWyd5wjvhfrA5UhxgDgEeq9VZ6Eg1wWqtWEx9EYSA';
    const cg = new CoinGeckoClient('k', 'https://pro-api.coingecko.com/api/v3', fakeFetch({ '/simple/price': { 'usd-coin': { ngn: 1500 } } }));
    const app = buildApp({ cg, getMint: async () => ({ ...f.goodMint, mintAuthority: 'Circle111111111111111111111111111111111111', freezeAuthority: 'Circle111111111111111111111111111111111111' }), now: () => f.NOW });
    const body = (await app.inject(`/v1/token/${USDC}/report`)).json();
    expect(body.checks.find((c: any) => c.id === 'mint_authority').value).toBe('Live (issuer)');
    expect(body.verdict).toBe('caution');
    expect(body.headline).toContain('no market data');
  });

  it('maps CoinGecko 429 to 429 on the batch price route', async () => {
    const cg = new CoinGeckoClient('k', 'https://x/api/v3', (async () => new Response('', { status: 429 })) as any);
    const app = buildApp({ cg, getMint: async () => null });
    const res = await app.inject(`/v1/prices?addresses=${f.ADDR}`);
    expect(res.statusCode).toBe(429);
    expect(CoinGeckoError).toBeDefined();
  });

  it('returns 422 with a plain message when the QR held a wallet address', async () => {
    const cg = new CoinGeckoClient('k', 'https://pro-api.coingecko.com/api/v3', fakeFetch(routes));
    const app = buildApp({ cg, getMint: async () => { throw new NotAMintError('wallet', '11111111111111111111111111111111'); } });
    const res = await app.inject(`/v1/token/${f.ADDR}/report`);
    expect(res.statusCode).toBe(422);
    expect(res.json()).toEqual({ error: 'This is a wallet address, not a token.', kind: 'wallet' });
  });
});

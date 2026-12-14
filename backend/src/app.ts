import Fastify from 'fastify';
import { CoinGeckoError } from './coingecko.js';
import { NotAMintError } from './solana.js';
import { JupiterError, type JupiterClient } from './jupiter.js';
import { prepareSwap, SwapError } from './swap.js';
import { buildHoldings, buildReport, type Deps } from './report.js';
import { WatchError, type WatchAction, type WatchStore } from './watch.js';
import { isSolanaAddress, num } from './util.js';

export function buildApp(deps: Deps, store?: WatchStore, jup?: JupiterClient) {
  const app = Fastify({ logger: { level: process.env.LOG_LEVEL ?? 'info', redact: ['req.headers.authorization'] } });

  app.get('/health', async () => ({ ok: true }));

  app.get<{ Params: { address: string } }>('/v1/token/:address/report', async (req, reply) => {
    const { address } = req.params;
    if (!isSolanaAddress(address)) return reply.code(400).send({ error: 'Not a valid Solana token address.' });
    return buildReport(address, deps);
  });

  app.get<{ Params: { address: string } }>('/v1/wallet/:address/holdings', async (req, reply) => {
    const { address } = req.params;
    if (!isSolanaAddress(address)) return reply.code(400).send({ error: 'Not a valid Solana wallet address.' });
    return buildHoldings(address, deps);
  });

  if (store) {
    app.post<{ Body: { action?: WatchAction; mint?: string; wallet?: string; issuedAt?: string; signedPayload?: string; symbol?: string } }>(
      '/v1/watch',
      async (req, reply) => {
        const b = req.body ?? {};
        if ((b.action !== 'watch' && b.action !== 'unwatch') || !b.mint || !b.wallet || !b.issuedAt || !b.signedPayload) {
          return reply.code(400).send({ error: 'Missing fields.' });
        }
        if (!isSolanaAddress(b.mint) || !isSolanaAddress(b.wallet)) return reply.code(400).send({ error: 'Bad address.' });
        const watches = store.apply({ action: b.action, mint: b.mint, wallet: b.wallet, issuedAt: b.issuedAt, signedPayload: b.signedPayload, symbol: b.symbol ?? null });
        if (b.action === 'watch') {
          // Take the baseline now so the watchlist shows a verdict straight away.
          void buildReport(b.mint, deps).then((r) => store.record(b.mint!, r)).catch(() => {});
        }
        return { watches };
      },
    );

    app.get<{ Params: { wallet: string } }>('/v1/watch/:wallet', async (req, reply) => {
      if (!isSolanaAddress(req.params.wallet)) return reply.code(400).send({ error: 'Bad address.' });
      return { watches: store.list(req.params.wallet) };
    });

    app.get<{ Params: { wallet: string }; Querystring: { since?: string } }>('/v1/alerts/:wallet', async (req, reply) => {
      if (!isSolanaAddress(req.params.wallet)) return reply.code(400).send({ error: 'Bad address.' });
      return { alerts: store.alerts(req.params.wallet, req.query.since) };
    });
  }

  if (jup) {
    app.post<{ Body: { wallet?: string; mint?: string; side?: 'buy' | 'sell'; solAmount?: number; percent?: number; acknowledgeRisk?: boolean } }>(
      '/v1/swap/prepare',
      async (req, reply) => {
        const b = req.body ?? {};
        if (!b.wallet || !b.mint || !isSolanaAddress(b.wallet) || !isSolanaAddress(b.mint)) return reply.code(400).send({ error: 'Bad address.' });
        if (b.side !== 'buy' && b.side !== 'sell') return reply.code(400).send({ error: 'side must be buy or sell.' });
        return prepareSwap({ wallet: b.wallet, mint: b.mint, side: b.side, solAmount: b.solAmount, percent: b.percent, acknowledgeRisk: b.acknowledgeRisk }, { ...deps, jup });
      },
    );
  }

  if (deps.getTxStatus) {
    const getTxStatus = deps.getTxStatus;
    app.get<{ Params: { sig: string } }>('/v1/tx/:sig', async (req, reply) => {
      if (!/^[1-9A-HJ-NP-Za-km-z]{64,90}$/.test(req.params.sig)) return reply.code(400).send({ error: 'Bad signature.' });
      return getTxStatus(req.params.sig);
    });
  }

  /** Batch prices for wallet holdings (up to 100 addresses, per CoinGecko's limit). */
  app.get<{ Querystring: { addresses?: string } }>('/v1/prices', async (req, reply) => {
    const addrs = (req.query.addresses ?? '').split(',').map((s) => s.trim()).filter(Boolean);
    if (!addrs.length || addrs.length > 100 || !addrs.every(isSolanaAddress)) {
      return reply.code(400).send({ error: 'Pass 1-100 Solana addresses as ?addresses=a,b,c' });
    }
    const r = await deps.cg.tokenPrices(addrs);
    const a = r?.data?.attributes ?? {};
    const out: Record<string, { usd: number | null; change24hPct: number | null }> = {};
    for (const addr of addrs) {
      out[addr] = { usd: num(a.token_prices?.[addr]), change24hPct: num(a.h24_price_change_percentage?.[addr]) };
    }
    return { prices: out, attribution: { text: 'Data provided by CoinGecko', url: 'https://www.coingecko.com' } };
  });

  app.setErrorHandler((err, _req, reply) => {
    if (err instanceof SwapError) {
      return reply.code(err.status).send({ error: err.message });
    }
    if (err instanceof JupiterError) {
      return reply.code(502).send({ error: err.status === 400 ? `No route: ${err.message}` : 'Jupiter is unavailable right now. Try again shortly.' });
    }
    if (err instanceof WatchError) {
      return reply.code(err.status).send({ error: err.message });
    }
    if (err instanceof NotAMintError) {
      return reply.code(422).send({ error: err.message, kind: err.kind });
    }
    if (err instanceof CoinGeckoError) {
      const status = err.status === 429 ? 429 : 502;
      return reply.code(status).send({ error: status === 429 ? 'Rate limited, try again shortly.' : 'Market data is unavailable right now.' });
    }
    app.log.error(err);
    return reply.code(500).send({ error: 'Internal error' });
  });

  return app;
}

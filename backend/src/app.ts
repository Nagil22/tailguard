import Fastify from 'fastify';
import { CoinGeckoError } from './coingecko.js';
import { NotAMintError } from './solana.js';
import { buildHoldings, buildReport, type Deps } from './report.js';
import { isSolanaAddress, num } from './util.js';

export function buildApp(deps: Deps) {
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

/**
 * Live smoke test against the real CoinGecko API and Solana RPC.
 * Run on your machine after putting your key in backend/.env:  npm run smoke
 * Prints a short report per token; never prints the key.
 */
import { CoinGeckoClient } from './coingecko.js';
import { loadConfig } from './config.js';
import { buildReport } from './report.js';
import { getOnchainMint } from './solana.js';

const TOKENS: Record<string, string> = {
  SOL: 'So11111111111111111111111111111111111111112',
  BONK: 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263',
  JUP: 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN',
  USDC: 'EPjFWyd5wjvhfrA5UhxgDgEeq9VZ6Eg1wWqtWEx9EYSA',
};

const cfg = loadConfig();
const cg = new CoinGeckoClient(cfg.coingeckoApiKey, cfg.coingeckoBaseUrl);
const deps = { cg, getMint: (a: string) => getOnchainMint(cfg.solanaRpcUrl, a) };

const extra = process.argv.slice(2);
const list = extra.length ? Object.fromEntries(extra.map((a) => [a.slice(0, 6), a])) : TOKENS;

// Surface the raw RPC error text for the on-chain check, which reports only "error" in the API.
async function rpcDiag(addr: string): Promise<string | null> {
  try {
    await getOnchainMint(cfg.solanaRpcUrl, addr);
    return null;
  } catch (e) {
    return (e as Error).message;
  }
}

let failed = 0;
for (const [sym, addr] of Object.entries(list)) {
  const r = await buildReport(addr, deps);
  // PASS = the report was built and every failure is explained (404 for unindexed tokens is fine).
  const hardErrors = r.unavailable.filter((u) => u.reason !== 'not_found');
  const ok = hardErrors.length === 0;
  if (!ok) failed++;
  const p = (n: number | null) => (n === null ? '?' : n.toPrecision(4));
  console.log(`\n${ok ? 'PASS' : 'FAIL'} ${sym} ${r.token.name ?? '(not indexed)'} | $${p(r.price.usd)} | NGN ${p(r.price.ngn)} | verdict=${r.verdict}${r.established ? ' (established)' : ''}`);
  console.log(`  ${r.headline}`);
  for (const c of r.checks) console.log(`  [${c.level.padEnd(7)}] ${c.label}: ${c.value}   <- ${c.source.name}`);
  if (r.unavailable.some((u) => u.source === 'on-chain mint')) console.log(`  on-chain detail: ${(await rpcDiag(addr)) ?? 'mint account not found'}`);
  if (r.unavailable.length) console.log(`  unavailable: ${r.unavailable.map((u) => `${u.source} (${u.reason})`).join(', ')}`);
}
process.exit(failed ? 1 : 0);

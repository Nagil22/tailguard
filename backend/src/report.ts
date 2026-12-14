import { CoinGeckoError, type CoinGeckoClient } from './coingecko.js';
import { assessRisk, type RiskResult } from './risk.js';
import { NotAMintError, type OnchainMint } from './solana.js';
import { mapLimit, priceMints } from './holdings.js';
import { num } from './util.js';

export interface Deps {
  cg: CoinGeckoClient;
  getMint: (addr: string) => Promise<OnchainMint | null>;
  getBalances?: (owner: string) => Promise<{ sol: number; tokens: { mint: string; amount: number; raw?: string; decimals?: number }[] }>;
  getTxStatus?: (sig: string) => Promise<{ status: string; error: string | null }>;
  now?: () => Date;
}

export interface Unavailable {
  source: string;
  reason: 'not_found' | 'rate_limited' | 'error';
}

export interface TokenReport extends RiskResult {
  /** False when CoinGecko has no on-chain record of this token (its lookups return 404). */
  indexed: boolean;
  token: { address: string; name: string | null; symbol: string | null; image: string | null };
  price: { usd: number | null; ngn: number | null; change24hPct: number | null; usdToNgn: number | null };
  topHolders: { rank: number; address: string; label: string | null; percentage: number | null }[];
  /** Data sources that failed, with why; shown to the user so nothing is silently missing. */
  unavailable: Unavailable[];
  fetchedAt: string;
  attribution: { text: string; url: string };
}

async function settle<T>(source: string, p: Promise<T>, missing: Unavailable[]): Promise<T | null> {
  try {
    return await p;
  } catch (e) {
    const reason = e instanceof CoinGeckoError ? (e.status === 404 ? 'not_found' : e.status === 429 ? 'rate_limited' : 'error') : 'error';
    missing.push({ source, reason });
    return null;
  }
}

export async function buildReport(address: string, deps: Deps): Promise<TokenReport> {
  const unavailable: Unavailable[] = [];
  // Check the account type first: a wallet address from a payment QR is not a token.
  let mintResult: Promise<OnchainMint | null>;
  try {
    const m = await deps.getMint(address);
    mintResult = Promise.resolve(m);
  } catch (e) {
    if (e instanceof NotAMintError) throw e;
    mintResult = Promise.reject(e);
  }
  const [info, pools, onchain, prices, holders, fx] = await Promise.all([
    settle('token info', deps.cg.tokenInfo(address), unavailable),
    settle('pools', deps.cg.tokenPools(address), unavailable),
    settle('on-chain mint', mintResult, unavailable),
    settle('price', deps.cg.tokenPrices([address]), unavailable),
    settle('top holders', deps.cg.topHolders(address, 10), unavailable),
    settle('NGN rate', deps.cg.usdToNgn(), unavailable),
  ]);

  // getMint resolves null only when the account doesn't exist; record that too.
  if (onchain === null && !unavailable.some((u) => u.source === 'on-chain mint')) {
    unavailable.push({ source: 'on-chain mint', reason: 'not_found' });
  }

  const attrs = info?.data?.attributes ?? null;
  const notFound = (s: string) => unavailable.some((u) => u.source === s && u.reason === 'not_found');
  const indexed = !(notFound('token info') && notFound('pools'));

  const risk = assessRisk({
    address,
    info: attrs,
    onchain,
    pools: Array.isArray(pools?.data) ? pools.data : null,
    now: deps.now?.(),
  });

  if (!indexed && risk.verdict !== 'high') {
    risk.verdict = 'caution';
    risk.headline = 'CoinGecko has no market data for this token, so most checks can’t be run. Only the on-chain checks below apply.';
  }

  const pa = prices?.data?.attributes;
  const pick = (o: any) => (o ? (o[address] ?? o[address.toLowerCase()]) : undefined);
  const usd = num(pick(pa?.token_prices));
  const change = num(pick(pa?.h24_price_change_percentage));

  return {
    ...risk,
    indexed,
    token: {
      address,
      name: attrs?.name ?? null,
      symbol: attrs?.symbol ?? null,
      image: attrs?.image_url && attrs.image_url !== 'missing.png' ? attrs.image_url : null,
    },
    price: { usd, ngn: usd !== null && fx ? usd * fx : null, change24hPct: change, usdToNgn: fx },
    topHolders: (holders?.data?.attributes?.holders ?? []).slice(0, 10).map((h: any) => ({
      rank: Number(h.rank),
      address: String(h.address),
      label: h.label ?? null,
      percentage: num(h.percentage),
    })),
    unavailable,
    fetchedAt: (deps.now?.() ?? new Date()).toISOString(),
    attribution: { text: 'Data provided by CoinGecko', url: 'https://www.coingecko.com' },
  };
}

export interface HoldingRow {
  mint: string;
  amount: number;
  name: string | null;
  symbol: string | null;
  image: string | null;
  priceUsd: number | null;
  valueUsd: number | null;
  verdict: TokenReport['verdict'] | null;
  headline: string | null;
  counts: TokenReport['counts'] | null;
}

export interface WalletHoldings {
  wallet: string;
  sol: { amount: number; priceUsd: number | null; valueUsd: number | null };
  holdings: HoldingRow[];
  totalUsd: number;
  /** Tokens beyond the risk-check limit, shown without a badge. */
  unchecked: number;
  usdToNgn: number | null;
  fetchedAt: string;
  attribution: { text: string; url: string };
}

export const MAX_CHECKED = 15;

export async function buildHoldings(owner: string, deps: Deps): Promise<WalletHoldings> {
  if (!deps.getBalances) throw new Error('balances not configured');
  const WSOL = 'So11111111111111111111111111111111111111112';
  const { sol, tokens } = await deps.getBalances(owner);
  const [prices, fx] = await Promise.all([
    priceMints(deps.cg, [WSOL, ...tokens.map((t) => t.mint)]),
    deps.cg.usdToNgn().catch(() => null),
  ]);
  const solPrice = prices.get(WSOL) ?? null;

  const rows = tokens
    .map((t) => {
      const p = prices.get(t.mint) ?? null;
      return { ...t, priceUsd: p, valueUsd: p === null ? null : p * t.amount };
    })
    // Valued first (largest first), then unpriced tokens: those are the ones most worth checking.
    .sort((a, b) => (b.valueUsd ?? -1) - (a.valueUsd ?? -1));

  const toCheck = rows.slice(0, MAX_CHECKED);
  const reports = await mapLimit(toCheck, 4, async (r) => {
    try {
      return await buildReport(r.mint, deps);
    } catch {
      return null;
    }
  });

  const holdings: HoldingRow[] = rows.map((r, i) => {
    const rep = i < reports.length ? reports[i] : null;
    return {
      mint: r.mint,
      amount: r.amount,
      name: rep?.token.name ?? null,
      symbol: rep?.token.symbol ?? null,
      image: rep?.token.image ?? null,
      priceUsd: r.priceUsd,
      valueUsd: r.valueUsd,
      verdict: rep?.verdict ?? null,
      headline: rep?.headline ?? null,
      counts: rep?.counts ?? null,
    };
  });

  const solValue = solPrice === null ? null : solPrice * sol;
  const totalUsd = (solValue ?? 0) + rows.reduce((s, r) => s + (r.valueUsd ?? 0), 0);
  return {
    wallet: owner,
    sol: { amount: sol, priceUsd: solPrice, valueUsd: solValue },
    holdings,
    totalUsd,
    unchecked: Math.max(0, rows.length - MAX_CHECKED),
    usdToNgn: fx,
    fetchedAt: (deps.now?.() ?? new Date()).toISOString(),
    attribution: { text: 'Data provided by CoinGecko', url: 'https://www.coingecko.com' },
  };
}

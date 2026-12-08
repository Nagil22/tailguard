import type { OnchainMint } from './solana.js';
import { fmtAge, fmtUsd, num } from './util.js';

/**
 * TailGuard risk engine.
 * Pure and deterministic: every check is computed from fetched data with fixed
 * thresholds. No LLM touches these numbers. Missing data becomes "unknown";
 * it is never guessed.
 */

export type Level = 'ok' | 'warn' | 'danger' | 'unknown';
export type Verdict = 'high' | 'caution' | 'lower';

export interface Source {
  name: string; // e.g. "CoinGecko API · Token Info"
  url?: string; // public page where a user can verify the figure
}

export interface Check {
  id: string;
  label: string;
  level: Level;
  value: string; // the figure, formatted
  detail: string; // plain-language explanation
  source: Source;
}

export interface RiskInput {
  address: string;
  info: any | null; // CoinGecko token info `data.attributes`
  onchain: OnchainMint | null; // Solana RPC mint account
  /** CoinGecko token pools `data[]`, or null if the lookup failed (unknown, not empty). */
  pools: any[] | null;
  now?: Date;
}

export const THRESHOLDS = {
  liquidityDangerUsd: 10_000,
  liquidityWarnUsd: 50_000,
  poolAgeDangerH: 24,
  poolAgeWarnH: 24 * 7,
  top10DangerPct: 50,
  top10WarnPct: 30,
  devDangerPct: 20,
  devWarnPct: 5,
  sellShareWarn: 0.65,
  sellShareDanger: 0.8,
  minTxCount: 20,
  gtScoreWarn: 30,
  // A token is "established" when it has traded for a while with deep liquidity.
  // For established tokens, market-behaviour checks (holder concentration,
  // developer holding, sell pressure) are capped at "warn": large treasuries,
  // exchanges and one bad day are normal there. Contract-level checks
  // (mint/freeze authority, Token-2022 traps, honeypot) are never capped.
  establishedMinAgeDays: 90,
  establishedMinLiquidityUsd: 250_000,
} as const;

/**
 * Regulated stablecoins whose issuer keeps mint/freeze authority by design.
 * A live authority on these is a known, disclosed property, not a rug signal,
 * so it is reported as a caution. Keep this list short and verifiable.
 */
export const KNOWN_ISSUERS: Record<string, string> = {
  EPjFWyd5wjvhfrA5UhxgDgEeq9VZ6Eg1wWqtWEx9EYSA: 'Circle (USDC)',
  Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB: 'Tether (USDT)',
};

const solscan = (a: string) => `https://solscan.io/token/${a}`;
const poolUrl = (p: string) => `https://www.geckoterminal.com/solana/pools/${p}`;
const SRC_INFO = 'CoinGecko API · Token Info';
const SRC_POOLS = 'CoinGecko API · Top Pools';
const SRC_RPC = 'Solana RPC · mint account';

/** CoinGecko returns authority as "no"/null when revoked; anything else means live. */
function cgAuthorityLive(v: unknown): boolean | null {
  if (v === undefined) return null;
  if (v === null || v === '' || v === 'no' || v === false) return false;
  return true;
}

function authorityCheck(kind: 'mint' | 'freeze', input: RiskInput): Check {
  const { onchain, info, address } = input;
  const label = kind === 'mint' ? 'Mint authority' : 'Freeze authority';
  const onchainVal = onchain ? (kind === 'mint' ? onchain.mintAuthority : onchain.freezeAuthority) : undefined;
  const cgLive = cgAuthorityLive(info?.[`${kind}_authority`]);

  let live: boolean | null;
  let source: Source;
  if (onchain) {
    live = onchainVal !== null;
    source = { name: SRC_RPC, url: solscan(address) };
  } else if (cgLive !== null) {
    live = cgLive;
    source = { name: SRC_INFO, url: solscan(address) };
  } else {
    return { id: `${kind}_authority`, label, level: 'unknown', value: 'No data', detail: `Could not read the ${kind} authority.`, source: { name: SRC_RPC } };
  }

  const issuer = KNOWN_ISSUERS[address];
  if (live && issuer) {
    return {
      id: `${kind}_authority`,
      label,
      level: 'warn',
      value: 'Live (issuer)',
      detail: `Held by ${issuer}. A regulated issuer can ${kind === 'mint' ? 'create new tokens' : 'freeze accounts, for example to comply with law enforcement'} by design.`,
      source,
    };
  }
  const detail = live
    ? kind === 'mint'
      ? 'Someone can still create new tokens, which can dilute what you hold.'
      : 'Someone can still freeze token accounts, so your tokens could be locked.'
    : kind === 'mint'
      ? 'No one can create more of this token.'
      : 'No one can freeze holders’ tokens.';
  return { id: `${kind}_authority`, label, level: live ? 'danger' : 'ok', value: live ? 'Live' : 'Revoked', detail, source };
}

const RISKY_EXTENSIONS: Record<string, { level: Level; why: string }> = {
  permanentDelegate: { level: 'danger', why: 'a permanent delegate can move or burn tokens from any wallet' },
  transferHook: { level: 'warn', why: 'a transfer hook runs custom code on every transfer and could block sells' },
  transferFeeConfig: { level: 'warn', why: 'a fee is taken on every transfer' },
  pausableConfig: { level: 'warn', why: 'transfers can be paused' },
  defaultAccountState: { level: 'warn', why: 'new holder accounts may start frozen' },
  nonTransferable: { level: 'danger', why: 'the token cannot be transferred or sold' },
};

function extensionsCheck(input: RiskInput): Check | null {
  const { onchain, address } = input;
  if (!onchain || onchain.program !== 'spl-token-2022') return null;
  const found = onchain.extensions.filter((e) => e in RISKY_EXTENSIONS);
  const source = { name: SRC_RPC, url: solscan(address) };
  if (found.length === 0) {
    return { id: 'token2022_extensions', label: 'Token-2022 extensions', level: 'ok', value: 'None risky', detail: 'Uses Token-2022 without extensions that can take or lock funds.', source };
  }
  const level: Level = found.some((e) => RISKY_EXTENSIONS[e].level === 'danger') ? 'danger' : 'warn';
  return {
    id: 'token2022_extensions',
    label: 'Token-2022 extensions',
    level,
    value: found.join(', '),
    detail: `Watch out: ${found.map((e) => RISKY_EXTENSIONS[e].why).join('; ')}.`,
    source,
  };
}

function honeypotCheck(input: RiskInput): Check {
  const v = input.info?.is_honeypot;
  const source = { name: SRC_INFO, url: solscan(input.address) };
  if (v === true) return { id: 'honeypot', label: 'Honeypot flag', level: 'danger', value: 'Flagged', detail: 'Flagged as a honeypot: buyers may not be able to sell.', source };
  if (v === false) return { id: 'honeypot', label: 'Honeypot flag', level: 'ok', value: 'Not flagged', detail: 'Not flagged as a honeypot.', source };
  return { id: 'honeypot', label: 'Honeypot flag', level: 'unknown', value: 'Unknown', detail: 'Honeypot status is not known for this token.', source };
}

function topPool(pools: any[]): any | null {
  let best: any = null;
  for (const p of pools) {
    if (!best || (num(p?.attributes?.reserve_in_usd) ?? 0) > (num(best?.attributes?.reserve_in_usd) ?? 0)) best = p;
  }
  return best;
}

function liquidityCheck(input: RiskInput): Check {
  const { pools, address } = input;
  if (pools === null) {
    return { id: 'liquidity', label: 'Liquidity', level: 'unknown', value: 'No data', detail: 'Could not load trading pools for this token.', source: { name: SRC_POOLS, url: solscan(address) } };
  }
  if (!pools.length) {
    return { id: 'liquidity', label: 'Liquidity', level: 'danger', value: 'No pools', detail: 'No trading pools found. You may not be able to sell.', source: { name: SRC_POOLS, url: solscan(address) } };
  }
  const total = pools.reduce((s, p) => s + (num(p?.attributes?.reserve_in_usd) ?? 0), 0);
  const tp = topPool(pools);
  const source = { name: SRC_POOLS, url: tp?.attributes?.address ? poolUrl(tp.attributes.address) : solscan(address) };
  const level: Level = total < THRESHOLDS.liquidityDangerUsd ? 'danger' : total < THRESHOLDS.liquidityWarnUsd ? 'warn' : 'ok';
  const detail =
    level === 'danger'
      ? 'Very thin liquidity: even small sells will move the price a lot.'
      : level === 'warn'
        ? 'Thin liquidity: larger trades will move the price.'
        : 'Enough liquidity for everyday-sized trades.';
  return { id: 'liquidity', label: 'Liquidity', level, value: fmtUsd(total), detail, source };
}

function poolAgeCheck(input: RiskInput): Check {
  const { address } = input;
  const pools = input.pools ?? [];
  const now = (input.now ?? new Date()).getTime();
  let oldest: { t: number; addr?: string } | null = null;
  for (const p of pools) {
    const t = Date.parse(p?.attributes?.pool_created_at ?? '');
    if (Number.isFinite(t) && (!oldest || t < oldest.t)) oldest = { t, addr: p?.attributes?.address };
  }
  if (!oldest) return { id: 'pool_age', label: 'Trading since', level: 'unknown', value: 'Unknown', detail: 'Pool creation time is not available.', source: { name: SRC_POOLS, url: solscan(address) } };
  const ageMs = now - oldest.t;
  const h = ageMs / 3_600_000;
  const level: Level = h < THRESHOLDS.poolAgeDangerH ? 'danger' : h < THRESHOLDS.poolAgeWarnH ? 'warn' : 'ok';
  const detail =
    level === 'danger' ? 'Brand new: most rug pulls happen in the first day.' : level === 'warn' ? 'Less than a week old: still early and risky.' : 'Has been trading for a while.';
  return { id: 'pool_age', label: 'Trading since', level, value: `${fmtAge(ageMs)} ago`, detail, source: { name: SRC_POOLS, url: oldest.addr ? poolUrl(oldest.addr) : solscan(address) } };
}

function concentrationCheck(input: RiskInput): Check {
  const top10 = num(input.info?.holders?.distribution_percentage?.top_10);
  const source = { name: `${SRC_INFO} (holders, beta)`, url: `${solscan(input.address)}#holders` };
  if (top10 === null) return { id: 'top10', label: 'Top 10 holders', level: 'unknown', value: 'Unknown', detail: 'Holder distribution is not available.', source };
  const level: Level = top10 > THRESHOLDS.top10DangerPct ? 'danger' : top10 > THRESHOLDS.top10WarnPct ? 'warn' : 'ok';
  const detail =
    level === 'ok'
      ? 'Supply is reasonably spread out.'
      : `The 10 biggest wallets hold ${top10.toFixed(1)}% of supply, so a few sellers can crash the price. (This can include pools and exchanges.)`;
  return { id: 'top10', label: 'Top 10 holders', level, value: `${top10.toFixed(1)}%`, detail, source };
}

function devCheck(input: RiskInput): Check {
  const pct = num(input.info?.developer_holding_percentage);
  const source = { name: SRC_INFO, url: solscan(input.address) };
  if (pct === null) return { id: 'dev_holding', label: 'Developer holding', level: 'unknown', value: 'Unknown', detail: 'Developer holding is not known.', source };
  const level: Level = pct > THRESHOLDS.devDangerPct ? 'danger' : pct > THRESHOLDS.devWarnPct ? 'warn' : 'ok';
  const detail = level === 'ok' ? 'The developer wallet holds little of the supply.' : `The developer wallet holds ${pct.toFixed(1)}% and could sell it at any time.`;
  return { id: 'dev_holding', label: 'Developer holding', level, value: `${pct.toFixed(1)}%`, detail, source };
}

function sellPressureCheck(input: RiskInput): Check {
  // Buy/sell transaction counts over the full last 24h, summed across all pools.
  const pools = input.pools ?? [];
  let buys = 0;
  let sells = 0;
  for (const p of pools) {
    const tx = p?.attributes?.transactions?.h24;
    buys += num(tx?.buys) ?? 0;
    sells += num(tx?.sells) ?? 0;
  }
  const tp = topPool(pools);
  const source: Source = { name: `${SRC_POOLS} (24h transactions)`, url: tp?.attributes?.address ? poolUrl(tp.attributes.address) : solscan(input.address) };
  if (buys + sells < THRESHOLDS.minTxCount) {
    return { id: 'sell_pressure', label: 'Sell pressure (24h)', level: 'unknown', value: 'Too little trading', detail: 'Not enough trading in the last 24 hours to judge.', source };
  }
  const share = sells / (buys + sells);
  const level: Level = share > THRESHOLDS.sellShareDanger ? 'danger' : share > THRESHOLDS.sellShareWarn ? 'warn' : 'ok';
  const pct = Math.round(share * 100);
  const detail =
    level === 'ok'
      ? `Buying and selling are balanced: ${pct}% of ${(buys + sells).toLocaleString('en-US')} trades were sells.`
      : `${pct}% of ${(buys + sells).toLocaleString('en-US')} trades in the last 24h were sells: holders are heading for the exit.`;
  return { id: 'sell_pressure', label: 'Sell pressure (24h)', level, value: `${pct}% sells`, detail, source };
}

function gtScoreCheck(input: RiskInput): Check {
  const s = num(input.info?.gt_score);
  const source = { name: `${SRC_INFO} (GeckoTerminal score)`, url: solscan(input.address) };
  if (s === null) return { id: 'gt_score', label: 'Trust score', level: 'unknown', value: 'Unknown', detail: 'No GeckoTerminal trust score yet.', source };
  const level: Level = s < THRESHOLDS.gtScoreWarn ? 'warn' : 'ok';
  return { id: 'gt_score', label: 'Trust score', level, value: `${Math.round(s)}/100`, detail: level === 'ok' ? 'GeckoTerminal’s trust score is reasonable.' : 'GeckoTerminal’s trust score is low.', source };
}

export interface RiskResult {
  established: boolean;
  verdict: Verdict;
  headline: string;
  counts: Record<Level, number>;
  checks: Check[];
}

/** True when the token has traded for a while with deep liquidity. */
export function isEstablished(input: RiskInput): boolean {
  const pools = input.pools ?? [];
  if (!pools.length) return false;
  const now = (input.now ?? new Date()).getTime();
  const liquidity = pools.reduce((s, p) => s + (num(p?.attributes?.reserve_in_usd) ?? 0), 0);
  const oldest = Math.min(...pools.map((p) => Date.parse(p?.attributes?.pool_created_at ?? '')).filter(Number.isFinite));
  if (!Number.isFinite(oldest)) return false;
  const ageDays = (now - oldest) / 86_400_000;
  return ageDays >= THRESHOLDS.establishedMinAgeDays && liquidity >= THRESHOLDS.establishedMinLiquidityUsd;
}

const CAPPED_WHEN_ESTABLISHED = new Set(['top10', 'dev_holding', 'sell_pressure']);

export function assessRisk(input: RiskInput): RiskResult {
  const established = isEstablished(input);
  const checks: Check[] = [
    authorityCheck('mint', input),
    authorityCheck('freeze', input),
    extensionsCheck(input),
    honeypotCheck(input),
    liquidityCheck(input),
    poolAgeCheck(input),
    concentrationCheck(input),
    devCheck(input),
    sellPressureCheck(input),
    gtScoreCheck(input),
  ]
    .filter((c): c is Check => c !== null)
    .map((c) =>
      established && c.level === 'danger' && CAPPED_WHEN_ESTABLISHED.has(c.id)
        ? { ...c, level: 'warn' as Level, detail: `${c.detail} This token is long-established with deep liquidity, so this is a caution rather than a red flag.` }
        : c,
    );

  const counts: Record<Level, number> = { ok: 0, warn: 0, danger: 0, unknown: 0 };
  for (const c of checks) counts[c.level]++;

  // Order: danger first, then warn, unknown, ok, so the card leads with what matters.
  const rank: Record<Level, number> = { danger: 0, warn: 1, unknown: 2, ok: 3 };
  checks.sort((a, b) => rank[a.level] - rank[b.level]);

  let verdict: Verdict;
  let headline: string;
  if (counts.danger > 0) {
    verdict = 'high';
    headline = `High risk: ${counts.danger} serious red flag${counts.danger > 1 ? 's' : ''}.`;
  } else if (counts.warn >= 2 || counts.unknown >= 4) {
    verdict = 'caution';
    headline = counts.warn >= 2 ? `Be careful: ${counts.warn} warning signs.` : 'Be careful: too little data to judge this token.';
  } else {
    verdict = 'lower';
    headline = 'No major red flags found. That is not a guarantee: only risk what you can lose.';
  }
  return { established, verdict, headline, counts, checks };
}

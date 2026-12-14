/**
 * TailGuard trade guard: pure rules that compare a Jupiter quote with CoinGecko's
 * market price and the token's risk verdict. No network access; fully testable.
 */
export type GuardLevel = 'ok' | 'warn' | 'block';

export interface GuardReason {
  level: GuardLevel;
  code: 'risk_high' | 'risk_caution' | 'gap_warn' | 'gap_block' | 'impact_warn' | 'impact_block' | 'no_market_price' | 'low_sol';
  text: string;
}

export interface GuardInput {
  side: 'buy' | 'sell';
  verdict: 'high' | 'caution' | 'lower' | null;
  /** What Jupiter says you'll receive, in UI units. */
  quotedOut: number;
  /** What CoinGecko's prices say you should receive, in UI units. Null if a price is missing. */
  expectedOut: number | null;
  priceImpactPct: number | null;
  /** SOL left after the trade (buy) or available for fees (sell). */
  solAfter: number;
}

export interface GuardResult {
  level: GuardLevel;
  /** True when the only blocking reason is the token's risk verdict: the user may proceed knowingly. */
  overridable: boolean;
  gapPct: number | null;
  reasons: GuardReason[];
}

export const GUARD = {
  gapWarnPct: 2,
  gapBlockPct: 10,
  impactWarnPct: 5,
  impactBlockPct: 15,
  minSolForFees: 0.003, // fees + a new token account's rent deposit
} as const;

export function evaluateGuard(i: GuardInput): GuardResult {
  const reasons: GuardReason[] = [];
  const gapPct = i.expectedOut && i.expectedOut > 0 ? ((i.expectedOut - i.quotedOut) / i.expectedOut) * 100 : null;

  if (i.side === 'buy' && i.verdict === 'high') {
    reasons.push({ level: 'block', code: 'risk_high', text: 'TailGuard rates this token high risk. Buying is blocked unless you choose to override.' });
  } else if (i.side === 'buy' && i.verdict === 'caution') {
    reasons.push({ level: 'warn', code: 'risk_caution', text: 'This token has warning signs. Only buy what you can afford to lose.' });
  }

  if (gapPct === null) {
    reasons.push({ level: 'warn', code: 'no_market_price', text: 'CoinGecko has no price for one side, so the quote can’t be checked against the market.' });
  } else if (gapPct > GUARD.gapBlockPct) {
    reasons.push({ level: 'block', code: 'gap_block', text: `You'd get ${gapPct.toFixed(1)}% less than CoinGecko's market price. That's too far off to be safe.` });
  } else if (gapPct > GUARD.gapWarnPct) {
    reasons.push({ level: 'warn', code: 'gap_warn', text: `You'd get ${gapPct.toFixed(1)}% less than CoinGecko's market price.` });
  }

  if (i.priceImpactPct !== null) {
    if (i.priceImpactPct > GUARD.impactBlockPct) {
      reasons.push({ level: 'block', code: 'impact_block', text: `This trade would move the price ${i.priceImpactPct.toFixed(1)}%. Liquidity is too thin.` });
    } else if (i.priceImpactPct > GUARD.impactWarnPct) {
      reasons.push({ level: 'warn', code: 'impact_warn', text: `This trade would move the price ${i.priceImpactPct.toFixed(1)}%.` });
    }
  }

  if (i.solAfter < GUARD.minSolForFees) {
    reasons.push({ level: 'block', code: 'low_sol', text: `Keep at least ${GUARD.minSolForFees} SOL for network fees. Try a smaller amount.` });
  }

  const blocks = reasons.filter((r) => r.level === 'block');
  const level: GuardLevel = blocks.length ? 'block' : reasons.some((r) => r.level === 'warn') ? 'warn' : 'ok';
  const overridable = blocks.length > 0 && blocks.every((r) => r.code === 'risk_high');
  return { level, overridable, gapPct, reasons };
}

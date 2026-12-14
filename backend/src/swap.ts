import { evaluateGuard, type GuardResult } from './guard.js';
import { WSOL_MINT } from './holdings.js';
import type { JupiterClient } from './jupiter.js';
import { buildReport, type Deps } from './report.js';
import { num } from './util.js';

export class SwapError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export interface SwapRequest {
  wallet: string;
  mint: string;
  side: 'buy' | 'sell';
  /** Buy: SOL to spend. */
  solAmount?: number;
  /** Sell: percentage of the holding to sell (1-100). */
  percent?: number;
  /** The user saw a high-risk warning and chose to buy anyway. */
  acknowledgeRisk?: boolean;
}

export interface SwapPreview {
  side: 'buy' | 'sell';
  mint: string;
  symbol: string | null;
  verdict: 'high' | 'caution' | 'lower';
  headline: string;
  pay: { mint: string; symbol: string; amount: number };
  receive: { mint: string; symbol: string; amount: number; minAmount: number };
  market: { expectedReceive: number | null; priceImpactPct: number | null; route: string[]; slippageBps: number };
  guard: GuardResult;
  /** Unsigned base64 transaction; present only when the guard allows it. */
  transaction: string | null;
  contextSlot: number | null;
  lastValidBlockHeight: number | null;
  attribution: { text: string; url: string };
}

const pow10 = (d: number) => 10 ** d;

export async function prepareSwap(req: SwapRequest, deps: Deps & { jup: JupiterClient }): Promise<SwapPreview> {
  if (!deps.getBalances) throw new SwapError(500, 'balances not configured');
  if (req.mint === WSOL_MINT) throw new SwapError(400, 'Pick a token other than SOL.');

  const [report, balances, mintInfo, prices] = await Promise.all([
    buildReport(req.mint, deps),
    deps.getBalances(req.wallet),
    deps.getMint(req.mint).catch(() => null),
    deps.cg.tokenPrices([WSOL_MINT, req.mint]).catch(() => null),
  ]);
  const holding = balances.tokens.find((t) => t.mint === req.mint);
  const decimals = mintInfo?.decimals ?? holding?.decimals ?? null;
  if (decimals === null) throw new SwapError(422, 'Could not read this token’s decimals on-chain.');
  const symbol = report.token.symbol ?? 'token';

  const p = prices?.data?.attributes?.token_prices ?? {};
  const solUsd = num(p[WSOL_MINT]);
  const tokUsd = num(p[req.mint]);

  let inputMint: string, outputMint: string, amountRaw: bigint, payUi: number, solAfter: number;
  if (req.side === 'buy') {
    const sol = Number(req.solAmount);
    if (!(sol > 0) || sol > 100) throw new SwapError(400, 'Enter how much SOL to spend.');
    inputMint = WSOL_MINT;
    outputMint = req.mint;
    amountRaw = BigInt(Math.floor(sol * 1e9));
    payUi = sol;
    solAfter = balances.sol - sol;
  } else {
    const pct = Number(req.percent);
    if (!(pct > 0 && pct <= 100)) throw new SwapError(400, 'Choose how much to sell (1-100%).');
    if (!holding?.raw || holding.raw === '0') throw new SwapError(400, `You don't hold any ${symbol}.`);
    inputMint = req.mint;
    outputMint = WSOL_MINT;
    amountRaw = (BigInt(holding.raw) * BigInt(Math.round(pct * 100))) / 10_000n;
    if (amountRaw <= 0n) throw new SwapError(400, 'Amount too small to sell.');
    payUi = Number(amountRaw) / pow10(decimals);
    solAfter = balances.sol;
  }

  const quote = await deps.jup.quote(inputMint, outputMint, amountRaw.toString());
  const outDecimals = req.side === 'buy' ? decimals : 9;
  const quotedOut = Number(quote.outAmount) / pow10(outDecimals);
  const minOut = Number(quote.otherAmountThreshold) / pow10(outDecimals);
  const priceIn = req.side === 'buy' ? solUsd : tokUsd;
  const priceOut = req.side === 'buy' ? tokUsd : solUsd;
  const expectedOut = priceIn && priceOut ? (payUi * priceIn) / priceOut : null;
  const impact = num(quote.priceImpactPct);

  const guard = evaluateGuard({
    side: req.side,
    verdict: report.verdict,
    quotedOut,
    expectedOut,
    priceImpactPct: impact === null ? null : impact * 100, // Jupiter returns a fraction
    solAfter,
  });

  const allowed = guard.level !== 'block' || (guard.overridable && req.acknowledgeRisk === true);
  const built = allowed ? await deps.jup.swapTransaction(quote, req.wallet) : null;

  return {
    side: req.side,
    mint: req.mint,
    symbol: report.token.symbol,
    verdict: report.verdict,
    headline: report.headline,
    pay: { mint: inputMint, symbol: req.side === 'buy' ? 'SOL' : symbol, amount: payUi },
    receive: { mint: outputMint, symbol: req.side === 'buy' ? symbol : 'SOL', amount: quotedOut, minAmount: minOut },
    market: {
      expectedReceive: expectedOut,
      priceImpactPct: impact === null ? null : impact * 100,
      route: [...new Set(quote.routePlan.map((r) => r.swapInfo?.label).filter((x): x is string => !!x))],
      slippageBps: quote.slippageBps,
    },
    guard,
    transaction: built?.swapTransaction ?? null,
    contextSlot: typeof quote.contextSlot === 'number' ? quote.contextSlot : null,
    lastValidBlockHeight: built?.lastValidBlockHeight ?? null,
    attribution: { text: 'Prices: Data provided by CoinGecko. Route: Jupiter.', url: 'https://www.coingecko.com' },
  };
}

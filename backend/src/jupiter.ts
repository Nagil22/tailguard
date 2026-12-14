type FetchFn = typeof fetch;

export interface JupQuote {
  inputMint: string;
  inAmount: string;
  outputMint: string;
  outAmount: string;
  otherAmountThreshold: string;
  slippageBps: number;
  priceImpactPct: string;
  routePlan: { swapInfo?: { label?: string } }[];
  contextSlot?: number;
  [k: string]: unknown;
}

export class JupiterError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

/**
 * Jupiter Swap API (v1 quote + swap). With JUPITER_API_KEY it uses api.jup.ag;
 * without one it falls back to the rate-limited public lite-api.jup.ag.
 */
export class JupiterClient {
  private base: string;
  constructor(private apiKey: string | undefined, private fetchFn: FetchFn = fetch) {
    this.base = apiKey ? 'https://api.jup.ag/swap/v1' : 'https://lite-api.jup.ag/swap/v1';
  }

  private headers(extra: Record<string, string> = {}) {
    return { accept: 'application/json', ...(this.apiKey ? { 'x-api-key': this.apiKey } : {}), ...extra };
  }

  async quote(inputMint: string, outputMint: string, amountRaw: string, slippageBps = 100): Promise<JupQuote> {
    const qs = new URLSearchParams({ inputMint, outputMint, amount: amountRaw, slippageBps: String(slippageBps), restrictIntermediateTokens: 'true' });
    const res = await this.fetchFn(`${this.base}/quote?${qs}`, { headers: this.headers(), signal: AbortSignal.timeout(10_000) });
    const body: any = await res.json().catch(() => ({}));
    if (!res.ok) throw new JupiterError(res.status, body?.error ?? `Jupiter quote failed (${res.status})`);
    return body as JupQuote;
  }

  /** Unsigned versioned transaction (base64) for the wallet to sign. */
  async swapTransaction(quote: JupQuote, userPublicKey: string): Promise<{ swapTransaction: string; lastValidBlockHeight: number }> {
    const res = await this.fetchFn(`${this.base}/swap`, {
      method: 'POST',
      headers: this.headers({ 'content-type': 'application/json' }),
      body: JSON.stringify({
        quoteResponse: quote,
        userPublicKey,
        wrapAndUnwrapSol: true,
        dynamicComputeUnitLimit: true,
        // Small, capped priority fee: test wallets hold very little SOL.
        prioritizationFeeLamports: { priorityLevelWithMaxLamports: { maxLamports: 200_000, priorityLevel: 'medium' } },
      }),
      signal: AbortSignal.timeout(15_000),
    });
    const body: any = await res.json().catch(() => ({}));
    if (!res.ok || !body?.swapTransaction) throw new JupiterError(res.status, body?.error ?? `Jupiter swap build failed (${res.status})`);
    return { swapTransaction: body.swapTransaction, lastValidBlockHeight: Number(body.lastValidBlockHeight ?? 0) };
  }
}

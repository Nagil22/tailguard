import type { CoinGeckoClient } from './coingecko.js';
import { num } from './util.js';

const TOKEN_PROGRAM = 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA';
const TOKEN_2022_PROGRAM = 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb';
export const WSOL_MINT = 'So11111111111111111111111111111111111111112';

type FetchFn = typeof fetch;

export interface RawHolding {
  mint: string;
  amount: number; // UI amount (decimals applied)
  raw?: string; // base units, exact
  decimals?: number;
}

async function rpc(rpcUrl: string, method: string, params: unknown[], fetchFn: FetchFn): Promise<any> {
  const res = await fetchFn(rpcUrl, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`Solana RPC ${res.status}`);
  const body: any = await res.json();
  if (body?.error) throw new Error(`Solana RPC error ${body.error.code ?? ''}: ${body.error.message ?? 'unknown'}`);
  return body.result;
}

/** SOL balance plus every SPL / Token-2022 balance above zero, merged by mint. Read straight from the chain. */
export async function getWalletBalances(rpcUrl: string, owner: string, fetchFn: FetchFn = fetch): Promise<{ sol: number; tokens: RawHolding[] }> {
  const [bal, spl, t22] = await Promise.all([
    rpc(rpcUrl, 'getBalance', [owner, { commitment: 'confirmed' }], fetchFn),
    rpc(rpcUrl, 'getTokenAccountsByOwner', [owner, { programId: TOKEN_PROGRAM }, { encoding: 'jsonParsed', commitment: 'confirmed' }], fetchFn),
    rpc(rpcUrl, 'getTokenAccountsByOwner', [owner, { programId: TOKEN_2022_PROGRAM }, { encoding: 'jsonParsed', commitment: 'confirmed' }], fetchFn),
  ]);
  const byMint = new Map<string, { amount: number; raw: bigint; decimals: number }>();
  for (const acc of [...(spl?.value ?? []), ...(t22?.value ?? [])]) {
    const info = acc?.account?.data?.parsed?.info;
    const mint: string | undefined = info?.mint;
    const amount = num(info?.tokenAmount?.uiAmountString) ?? 0;
    const raw = BigInt(info?.tokenAmount?.amount ?? '0');
    const decimals = Number(info?.tokenAmount?.decimals ?? 0);
    if (mint && amount > 0) {
      const prev = byMint.get(mint);
      byMint.set(mint, { amount: (prev?.amount ?? 0) + amount, raw: (prev?.raw ?? 0n) + raw, decimals });
    }
  }
  return {
    sol: (Number(bal?.value ?? 0) || 0) / 1e9,
    tokens: [...byMint].map(([mint, v]) => ({ mint, amount: v.amount, raw: v.raw.toString(), decimals: v.decimals })),
  };
}

/** Prices for many mints, in CoinGecko's batches of 100. Missing prices stay null. */
export async function priceMints(cg: CoinGeckoClient, mints: string[]): Promise<Map<string, number | null>> {
  const out = new Map<string, number | null>();
  for (let i = 0; i < mints.length; i += 100) {
    const chunk = mints.slice(i, i + 100);
    const r = await cg.tokenPrices(chunk);
    const p = r?.data?.attributes?.token_prices ?? {};
    for (const m of chunk) out.set(m, num(p[m]));
  }
  return out;
}

/** Run fn over items with at most `limit` in flight. */
export async function mapLimit<T, R>(items: T[], limit: number, fn: (t: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  async function worker() {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i]);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}

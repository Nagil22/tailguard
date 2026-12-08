import { TtlCache } from './util.js';

export class CoinGeckoError extends Error {
  constructor(public status: number, public path: string, message: string) {
    super(message);
  }
}

type FetchFn = typeof fetch;

/** Thin CoinGecko Pro API client. The key only ever lives here, server-side. */
export class CoinGeckoClient {
  private cache = new TtlCache();
  constructor(
    private apiKey: string,
    private baseUrl: string,
    private fetchFn: FetchFn = fetch,
  ) {}

  async get<T>(path: string, query: Record<string, string> = {}, ttlMs = 30_000): Promise<T> {
    const qs = new URLSearchParams(query).toString();
    const url = `${this.baseUrl}${path}${qs ? `?${qs}` : ''}`;
    const cached = this.cache.get<T>(url, ttlMs);
    if (cached !== undefined) return cached;

    const res = await this.fetchFn(url, {
      headers: { accept: 'application/json', 'x-cg-pro-api-key': this.apiKey },
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) {
      // Never echo the key or full URL with secrets; path only.
      throw new CoinGeckoError(res.status, path, `CoinGecko ${res.status} on ${path}`);
    }
    const body = (await res.json()) as T;
    this.cache.set(url, body);
    return body;
  }

  // --- Endpoints used by TailGuard (all documented at docs.coingecko.com/reference) ---
  tokenInfo(addr: string) {
    return this.get<any>(`/onchain/networks/solana/tokens/${addr}/info`, {}, 5 * 60_000);
  }
  tokenPools(addr: string) {
    return this.get<any>(`/onchain/networks/solana/tokens/${addr}/pools`, { include: 'dex' });
  }
  topHolders(addr: string, n = 10) {
    return this.get<any>(`/onchain/networks/solana/tokens/${addr}/top_holders`, { holders: String(n) }, 5 * 60_000);
  }
  tokenPrices(addrs: string[]) {
    return this.get<any>(`/onchain/simple/networks/solana/token_price/${addrs.join(',')}`, {
      include_24hr_price_change: 'true',
      include_total_reserve_in_usd: 'true',
      include_market_cap: 'true',
      mcap_fdv_fallback: 'true',
    });
  }
  /** USD -> NGN rate, via USDC priced in NGN. */
  async usdToNgn(): Promise<number | null> {
    const r = await this.get<any>('/simple/price', { ids: 'usd-coin', vs_currencies: 'ngn' }, 10 * 60_000);
    const v = r?.['usd-coin']?.ngn;
    return typeof v === 'number' ? v : null;
  }
}

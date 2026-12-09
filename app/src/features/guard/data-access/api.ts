import type { TokenReport, WalletHoldings } from './types'

/**
 * TailGuard backend URL. Not a secret: the CoinGecko key lives only on the backend.
 * Dev: `adb reverse tcp:8787 tcp:8787` then the default works over USB.
 * Release: set EXPO_PUBLIC_API_URL to the deployed HTTPS backend before building.
 */
export const API_URL = (process.env.EXPO_PUBLIC_API_URL ?? 'http://localhost:8787').replace(/\/$/, '')

const BASE58 = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/

/** Pulls a Solana address out of pasted text, a solana: URI, or a Solscan/Jupiter/GeckoTerminal link. */
export function extractAddress(input: string): string | null {
  const text = input.trim()
  if (BASE58.test(text)) return text
  const candidates = text.split(/[\s/?=&:#,-]+/).filter((s) => BASE58.test(s))
  return candidates.length ? candidates[candidates.length - 1] : null
}

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message)
  }
}

async function getJson<T>(path: string, signal?: AbortSignal): Promise<T> {
  let res: Response
  try {
    res = await fetch(`${API_URL}${path}`, { signal })
  } catch {
    throw new ApiError(0, `Can't reach the TailGuard server at ${API_URL}.`)
  }
  if (!res.ok) {
    const body = await res.json().catch(() => ({}))
    throw new ApiError(res.status, body?.error ?? `Server error ${res.status}`)
  }
  return (await res.json()) as T
}

export function fetchReport(address: string, signal?: AbortSignal): Promise<TokenReport> {
  return getJson<TokenReport>(`/v1/token/${address}/report`, signal)
}

export function fetchHoldings(wallet: string, signal?: AbortSignal): Promise<WalletHoldings> {
  return getJson<WalletHoldings>(`/v1/wallet/${wallet}/holdings`, signal)
}

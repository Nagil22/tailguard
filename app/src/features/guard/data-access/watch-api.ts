import { getBase64Decoder } from '@solana/kit'
import type { useMobileWallet } from '@wallet-ui/react-native-kit'

import { API_URL, ApiError } from './api'

export type WatchAction = 'watch' | 'unwatch'

export interface Snapshot {
  verdict: 'high' | 'caution' | 'lower'
  dangers: string[]
  priceUsd: number | null
  at: string
}
export interface Watch {
  wallet: string
  mint: string
  symbol: string | null
  createdAt: string
  last: Snapshot | null
}
export interface Alert {
  id: string
  wallet: string
  mint: string
  symbol: string | null
  at: string
  title: string
  body: string
}

/** Must match backend/src/watch.ts watchMessage() exactly. */
export function watchMessage(action: WatchAction, mint: string, wallet: string, issuedAt: string): string {
  return `TailGuard\nAction: ${action}\nToken: ${mint}\nWallet: ${wallet}\nIssued: ${issuedAt}`
}

async function send<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response
  try {
    res = await fetch(`${API_URL}${path}`, init)
  } catch {
    throw new ApiError(0, `Can't reach the TailGuard server at ${API_URL}.`)
  }
  const body = await res.json().catch(() => ({}))
  if (!res.ok) throw new ApiError(res.status, body?.error ?? `Server error ${res.status}`)
  return body as T
}

/**
 * Proves wallet ownership by signing a short text message in the wallet app.
 * This is not a transaction: it costs nothing and moves nothing.
 */
export async function signedWatch(opts: {
  action: WatchAction
  mint: string
  symbol: string | null
  wallet: string
  signMessages: ReturnType<typeof useMobileWallet>['signMessages']
}): Promise<Watch[]> {
  const issuedAt = new Date().toISOString()
  const message = watchMessage(opts.action, opts.mint, opts.wallet, issuedAt)
  const signed = await opts.signMessages(new TextEncoder().encode(message))
  if (!signed) throw new Error('The wallet did not return a signature.')
  const signedPayload = getBase64Decoder().decode(signed)
  const r = await send<{ watches: Watch[] }>('/v1/watch', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ action: opts.action, mint: opts.mint, wallet: opts.wallet, issuedAt, signedPayload, symbol: opts.symbol }),
  })
  return r.watches
}

export const fetchWatches = (wallet: string) => send<{ watches: Watch[] }>(`/v1/watch/${wallet}`).then((r) => r.watches)
export const fetchAlerts = (wallet: string, since?: string) =>
  send<{ alerts: Alert[] }>(`/v1/alerts/${wallet}${since ? `?since=${encodeURIComponent(since)}` : ''}`).then((r) => r.alerts)

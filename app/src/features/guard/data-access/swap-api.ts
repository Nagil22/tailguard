import { API_URL, ApiError } from './api'

export type GuardLevel = 'ok' | 'warn' | 'block'
export interface GuardReason {
  level: GuardLevel
  code: string
  text: string
}
export interface SwapPreview {
  side: 'buy' | 'sell'
  mint: string
  symbol: string | null
  verdict: 'high' | 'caution' | 'lower'
  headline: string
  pay: { mint: string; symbol: string; amount: number }
  receive: { mint: string; symbol: string; amount: number; minAmount: number }
  market: { expectedReceive: number | null; priceImpactPct: number | null; route: string[]; slippageBps: number }
  guard: { level: GuardLevel; overridable: boolean; gapPct: number | null; reasons: GuardReason[] }
  transaction: string | null
  contextSlot: number | null
  lastValidBlockHeight: number | null
  attribution: { text: string; url: string }
}

export interface SwapRequest {
  wallet: string
  mint: string
  side: 'buy' | 'sell'
  solAmount?: number
  percent?: number
  acknowledgeRisk?: boolean
}

async function call<T>(path: string, init?: RequestInit): Promise<T> {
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

export const prepareSwap = (req: SwapRequest) =>
  call<SwapPreview>('/v1/swap/prepare', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(req) })

export const fetchTxStatus = (sig: string) =>
  call<{ status: 'pending' | 'confirmed' | 'finalized' | 'failed' | 'unknown'; error: string | null }>(`/v1/tx/${sig}`)

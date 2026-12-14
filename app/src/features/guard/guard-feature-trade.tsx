import Ionicons from '@expo/vector-icons/Ionicons'
import { getBase58Decoder, getBase64Encoder, getTransactionDecoder } from '@solana/kit'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useMobileWallet } from '@wallet-ui/react-native-kit'
import * as Linking from 'expo-linking'
import { router, useLocalSearchParams } from 'expo-router'
import { Button } from 'heroui-native/button'
import { Card } from 'heroui-native/card'
import { useEffect, useState } from 'react'
import { ActivityIndicator, Pressable, Text, TextInput, View } from 'react-native'

import { ShellUiPage } from '@/features/shell/ui/shell-ui-page'
import { fetchTxStatus, prepareSwap, type SwapPreview } from './data-access/swap-api'
import { GuardUiAttribution } from './ui/guard-ui-attribution'

const BUY_PRESETS = [0.005, 0.01, 0.02]
const SELL_PRESETS = [25, 50, 100]
const QUOTE_TTL_MS = 45_000 // Jupiter transactions carry a recent blockhash; refresh before it expires

const LEVEL_COLOR = { ok: '#059669', warn: '#D97706', block: '#DC2626' } as const
const LEVEL_ICON = { ok: 'shield-checkmark', warn: 'warning', block: 'hand-left' } as const

function fmt(n: number): string {
  if (n === 0) return '0'
  if (n >= 1000) return n.toLocaleString('en-US', { maximumFractionDigits: 0 })
  if (n >= 1) return n.toFixed(4)
  return n.toPrecision(4)
}

type Phase = { kind: 'idle' } | { kind: 'signing' } | { kind: 'confirming'; sig: string } | { kind: 'done'; sig: string } | { kind: 'failed'; sig?: string; message: string }

/** Guarded swap: Jupiter quote, checked against CoinGecko's market price and TailGuard's risk verdict, signed via Mobile Wallet Adapter. */
export function GuardFeatureTrade() {
  const params = useLocalSearchParams<{ mint: string; side?: 'buy' | 'sell'; symbol?: string }>()
  const side = params.side === 'sell' ? 'sell' : 'buy'
  const symbol = params.symbol || 'token'
  const { account, connect, signAndSendTransactions } = useMobileWallet()
  const qc = useQueryClient()

  const [solAmount, setSolAmount] = useState(String(BUY_PRESETS[1]))
  const [percent, setPercent] = useState(SELL_PRESETS[1])
  const [preview, setPreview] = useState<{ data: SwapPreview; at: number } | null>(null)
  const [phase, setPhase] = useState<Phase>({ kind: 'idle' })
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(t)
  }, [])

  const quote = useMutation({
    mutationFn: async (acknowledgeRisk: boolean) => {
      const acct = account ?? (await connect())
      return prepareSwap({
        wallet: String(acct.address),
        mint: params.mint,
        side,
        solAmount: side === 'buy' ? Number(solAmount) : undefined,
        percent: side === 'sell' ? percent : undefined,
        acknowledgeRisk,
      })
    },
    onSuccess: (data) => {
      setPreview({ data, at: Date.now() })
      setPhase({ kind: 'idle' })
    },
  })

  const expired = preview ? now - preview.at > QUOTE_TTL_MS : false
  const p = preview?.data

  async function confirm() {
    if (!p?.transaction) return
    setPhase({ kind: 'signing' })
    try {
      const tx = getTransactionDecoder().decode(getBase64Encoder().encode(p.transaction))
      const sigBytes = await signAndSendTransactions(tx, BigInt(p.contextSlot ?? 0))
      const sig = getBase58Decoder().decode(sigBytes as unknown as Uint8Array)
      setPhase({ kind: 'confirming', sig })
      for (let i = 0; i < 30; i++) {
        await new Promise((r) => setTimeout(r, 2000))
        const s = await fetchTxStatus(sig).catch(() => null)
        if (s?.status === 'confirmed' || s?.status === 'finalized') {
          setPhase({ kind: 'done', sig })
          void qc.invalidateQueries({ queryKey: ['holdings'] })
          return
        }
        if (s?.status === 'failed') {
          setPhase({ kind: 'failed', sig, message: 'The transaction failed on-chain (often slippage). No tokens were swapped; only the network fee was spent.' })
          return
        }
      }
      setPhase({ kind: 'failed', sig, message: 'Not confirmed yet. Check the transaction on Solscan.' })
    } catch (e) {
      setPhase({ kind: 'failed', message: (e as Error).message || 'Cancelled in the wallet.' })
    }
  }

  const busy = quote.isPending || phase.kind === 'signing' || phase.kind === 'confirming'

  return (
    <ShellUiPage>
      <View className="flex-row items-center justify-between">
        <Text className="text-2xl font-bold text-neutral-900 dark:text-white">
          {side === 'buy' ? 'Buy' : 'Sell'} {symbol}
        </Text>
        <Pressable accessibilityLabel="Close" onPress={() => router.back()}>
          <Ionicons color="#9CA3AF" name="close" size={26} />
        </Pressable>
      </View>
      <Text className="text-sm text-neutral-600 dark:text-neutral-300">
        TailGuard checks Jupiter&apos;s quote against CoinGecko&apos;s market price and this token&apos;s risk before you sign.
      </Text>

      {/* Amount */}
      <Card className="gap-3 p-4">
        <Text className="text-sm font-semibold text-neutral-500">{side === 'buy' ? 'Spend (SOL)' : 'Sell'}</Text>
        {side === 'buy' ? (
          <>
            <TextInput
              className="rounded-xl border border-neutral-300 px-4 py-3 text-xl text-neutral-900 dark:border-neutral-700 dark:text-white"
              keyboardType="decimal-pad"
              onChangeText={(t) => {
                setSolAmount(t.replace(',', '.'))
                setPreview(null)
              }}
              value={solAmount}
            />
            <View className="flex-row gap-2">
              {BUY_PRESETS.map((v) => (
                <Button className="flex-1" key={v} onPress={() => { setSolAmount(String(v)); setPreview(null) }} size="sm" variant={Number(solAmount) === v ? 'primary' : 'outline'}>
                  <Button.Label>{v} SOL</Button.Label>
                </Button>
              ))}
            </View>
          </>
        ) : (
          <View className="flex-row gap-2">
            {SELL_PRESETS.map((v) => (
              <Button className="flex-1" key={v} onPress={() => { setPercent(v); setPreview(null) }} size="sm" variant={percent === v ? 'primary' : 'outline'}>
                <Button.Label>{v}%</Button.Label>
              </Button>
            ))}
          </View>
        )}
        <Button isDisabled={busy} onPress={() => quote.mutate(false)}>
          <Button.Label>{quote.isPending ? 'Checking quote…' : preview ? 'Refresh quote' : 'Get checked quote'}</Button.Label>
        </Button>
        {quote.isError ? <Text className="text-sm text-red-600">{(quote.error as Error).message}</Text> : null}
      </Card>

      {/* Preview */}
      {p ? (
        <Card className="gap-3 p-4">
          <View className="gap-1">
            <Text className="text-xs text-neutral-500">You pay</Text>
            <Text className="text-xl font-semibold text-neutral-900 dark:text-white">
              {fmt(p.pay.amount)} {p.pay.symbol}
            </Text>
            <Text className="pt-1 text-xs text-neutral-500">You get (Jupiter quote)</Text>
            <Text className="text-xl font-semibold text-neutral-900 dark:text-white">
              ~{fmt(p.receive.amount)} {p.receive.symbol}
            </Text>
            <Text className="text-xs text-neutral-500">
              At least {fmt(p.receive.minAmount)} after {p.market.slippageBps / 100}% slippage · via {p.market.route.join(' → ') || 'Jupiter'}
            </Text>
          </View>

          <View className="gap-1 rounded-xl bg-neutral-100 p-3 dark:bg-neutral-900">
            <Text className="text-xs font-semibold text-neutral-500">Market check</Text>
            <Text className="text-sm text-neutral-800 dark:text-neutral-200">
              CoinGecko price says: {p.market.expectedReceive === null ? 'no price available' : `~${fmt(p.market.expectedReceive)} ${p.receive.symbol}`}
            </Text>
            {p.guard.gapPct !== null ? (
              <Text className="text-sm text-neutral-800 dark:text-neutral-200">
                Quote vs market: {p.guard.gapPct <= 0 ? `${Math.abs(p.guard.gapPct).toFixed(2)}% better` : `${p.guard.gapPct.toFixed(2)}% worse`}
              </Text>
            ) : null}
            {p.market.priceImpactPct !== null ? (
              <Text className="text-sm text-neutral-800 dark:text-neutral-200">Price impact: {p.market.priceImpactPct.toFixed(2)}%</Text>
            ) : null}
          </View>

          {/* Guard verdict */}
          <View className="gap-2 rounded-xl p-3" style={{ backgroundColor: `${LEVEL_COLOR[p.guard.level]}1A` }}>
            <View className="flex-row items-center gap-2">
              <Ionicons color={LEVEL_COLOR[p.guard.level]} name={LEVEL_ICON[p.guard.level]} size={20} />
              <Text className="text-base font-bold" style={{ color: LEVEL_COLOR[p.guard.level] }}>
                {p.guard.level === 'ok' ? 'Quote checks out' : p.guard.level === 'warn' ? 'Proceed with care' : 'TailGuard blocked this trade'}
              </Text>
            </View>
            {p.guard.reasons.length === 0 ? (
              <Text className="text-sm text-neutral-800 dark:text-neutral-200">The quote matches CoinGecko&apos;s market price and the token has no major red flags.</Text>
            ) : (
              p.guard.reasons.map((r) => (
                <Text className="text-sm text-neutral-800 dark:text-neutral-200" key={r.code}>
                  • {r.text}
                </Text>
              ))
            )}
            {p.guard.level === 'block' && p.guard.overridable && !p.transaction ? (
              <Button isDisabled={busy} onPress={() => quote.mutate(true)} size="sm" variant="outline">
                <Button.Label>I understand the risk, let me buy anyway</Button.Label>
              </Button>
            ) : null}
          </View>

          {expired && phase.kind === 'idle' ? (
            <Text className="text-sm text-amber-600">Quote expired. Tap “Refresh quote” for a fresh price.</Text>
          ) : null}

          <Button isDisabled={!p.transaction || expired || busy || phase.kind === 'done'} onPress={() => void confirm()} size="lg">
            <Button.Label>
              {phase.kind === 'signing' ? 'Confirm in your wallet…' : phase.kind === 'confirming' ? 'Sending…' : `Confirm ${side} in wallet`}
            </Button.Label>
          </Button>
          <GuardUiAttribution />
        </Card>
      ) : null}

      {/* Result */}
      {phase.kind === 'confirming' ? (
        <View className="flex-row items-center gap-2">
          <ActivityIndicator />
          <Text className="text-sm text-neutral-600 dark:text-neutral-300">Waiting for Solana to confirm…</Text>
        </View>
      ) : null}
      {phase.kind === 'done' || phase.kind === 'failed' ? (
        <Card className="gap-2 p-4">
          <Text className="text-base font-bold" style={{ color: phase.kind === 'done' ? LEVEL_COLOR.ok : LEVEL_COLOR.block }}>
            {phase.kind === 'done' ? 'Done: confirmed on Solana' : 'Not completed'}
          </Text>
          {phase.kind === 'failed' ? <Text className="text-sm text-neutral-700 dark:text-neutral-300">{phase.message}</Text> : null}
          {phase.sig ? (
            <Text className="text-sm text-sky-700 underline dark:text-sky-400" onPress={() => void Linking.openURL(`https://solscan.io/tx/${phase.sig}`)}>
              View transaction on Solscan
            </Text>
          ) : null}
          {phase.kind === 'done' ? (
            <Button onPress={() => router.navigate('/wallet')} variant="outline">
              <Button.Label>See it in your tokens</Button.Label>
            </Button>
          ) : null}
        </Card>
      ) : null}
    </ShellUiPage>
  )
}

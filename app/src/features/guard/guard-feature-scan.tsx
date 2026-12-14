import Ionicons from '@expo/vector-icons/Ionicons'
import * as Clipboard from 'expo-clipboard'
import { Button } from 'heroui-native/button'
import { router, useLocalSearchParams } from 'expo-router'
import { useEffect, useState } from 'react'
import { ActivityIndicator, Text, TextInput, View } from 'react-native'

import { ShellUiPage } from '@/features/shell/ui/shell-ui-page'
import { extractAddress } from './data-access/api'
import type { Currency } from './data-access/format'
import { useTokenReport } from './data-access/use-token-report'
import { GuardUiRiskCard } from './ui/guard-ui-risk-card'
import { GuardUiWatchButton } from './ui/guard-ui-watch-button'

const EXAMPLES = [
  { label: 'BONK', address: 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263' },
  { label: 'JUP', address: 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN' },
]

export function GuardFeatureScan() {
  const params = useLocalSearchParams<{ address?: string }>()
  const [text, setText] = useState('')
  const [address, setAddress] = useState<string | null>(null)
  const [inputError, setInputError] = useState<string | null>(null)
  const [currency, setCurrency] = useState<Currency>('usd')
  const report = useTokenReport(address)

  // Deep links / later: QR scanner and Android share sheet route here with ?address=
  useEffect(() => {
    if (params.address) submit(params.address)
  }, [params.address])

  function submit(input: string) {
    const a = extractAddress(input)
    if (!a) {
      setInputError('That doesn’t look like a Solana token address.')
      return
    }
    setInputError(null)
    setText(a)
    setAddress(a)
  }

  async function pasteAndCheck() {
    const clip = await Clipboard.getStringAsync()
    setText(clip)
    submit(clip)
  }

  return (
    <ShellUiPage>
      <View className="gap-2">
        <Text className="text-2xl font-bold text-neutral-900 dark:text-white">Check a token before you buy</Text>
        <Text className="text-sm text-neutral-600 dark:text-neutral-300">
          Paste a Solana token address or link. Every number comes from CoinGecko or the Solana chain.
        </Text>
      </View>

      <View className="gap-2">
        <TextInput
          autoCapitalize="none"
          autoCorrect={false}
          className="rounded-xl border border-neutral-300 px-4 py-3 text-base text-neutral-900 dark:border-neutral-700 dark:text-white"
          onChangeText={setText}
          onSubmitEditing={() => submit(text)}
          placeholder="Token address or link"
          placeholderTextColor="#9CA3AF"
          returnKeyType="search"
          value={text}
        />
        {inputError ? <Text className="text-sm text-red-600">{inputError}</Text> : null}
        <Button onPress={() => router.push('/scan')} size="lg">
          <View className="flex-row items-center gap-2">
            <Ionicons color="#fff" name="qr-code-outline" size={20} />
            <Button.Label>Scan a QR code</Button.Label>
          </View>
        </Button>
        <View className="flex-row gap-2">
          <Button className="flex-1" onPress={() => submit(text)} variant="secondary">
            <Button.Label>Check</Button.Label>
          </Button>
          <Button className="flex-1" onPress={() => void pasteAndCheck()} variant="outline">
            <View className="flex-row items-center gap-2">
              <Ionicons name="clipboard-outline" size={16} />
              <Button.Label>Paste</Button.Label>
            </View>
          </Button>
        </View>
        {!address ? (
          <View className="flex-row flex-wrap items-center gap-2">
            <Text className="text-xs text-neutral-500">Try:</Text>
            {EXAMPLES.map((e) => (
              <Text className="text-xs text-sky-700 underline dark:text-sky-400" key={e.label} onPress={() => submit(e.address)}>
                {e.label}
              </Text>
            ))}
          </View>
        ) : null}
      </View>

      {report.isLoading ? (
        <View className="items-center gap-2 py-8">
          <ActivityIndicator />
          <Text className="text-sm text-neutral-500">Checking liquidity, holders and the mint on-chain…</Text>
        </View>
      ) : report.isError ? (
        <View className="gap-2 rounded-xl bg-red-50 p-4 dark:bg-red-950">
          <Text className="font-semibold text-red-700 dark:text-red-300">Couldn&apos;t check this token</Text>
          <Text className="text-sm text-red-700 dark:text-red-300">{(report.error as Error).message}</Text>
          <Button onPress={() => void report.refetch()} size="sm" variant="outline">
            <Button.Label>Try again</Button.Label>
          </Button>
        </View>
      ) : report.data ? (
        <View className="gap-4">
          <GuardUiRiskCard
            currency={currency}
            onToggleCurrency={() => setCurrency((c) => (c === 'usd' ? 'ngn' : 'usd'))}
            report={report.data}
          />
          <View className="flex-row gap-2">
            <Button
              className="flex-1"
              onPress={() => router.push({ pathname: '/trade', params: { mint: report.data!.token.address, side: 'buy', symbol: report.data!.token.symbol ?? '' } })}
            >
              <Button.Label>Buy (guarded)</Button.Label>
            </Button>
            <Button
              className="flex-1"
              onPress={() => router.push({ pathname: '/trade', params: { mint: report.data!.token.address, side: 'sell', symbol: report.data!.token.symbol ?? '' } })}
              variant="outline"
            >
              <Button.Label>Sell</Button.Label>
            </Button>
          </View>
          <GuardUiWatchButton mint={report.data.token.address} symbol={report.data.token.symbol} />
        </View>
      ) : null}
    </ShellUiPage>
  )
}

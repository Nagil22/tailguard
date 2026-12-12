import Ionicons from '@expo/vector-icons/Ionicons'
import { useMobileWallet } from '@wallet-ui/react-native-kit'
import { router } from 'expo-router'
import { Card } from 'heroui-native/card'
import { Pressable, Text } from 'react-native'

import { ShellUiPage } from '@/features/shell/ui/shell-ui-page'
import { WalletUiConnectButton } from '@/features/wallet/ui/wallet-ui-connect-button'
import { shortAddress } from './data-access/format'
import { useAlerts, useWatches } from './data-access/use-watch'
import { VERDICT_STYLE } from './ui/guard-ui-level'

const open = (mint: string) => router.navigate({ pathname: '/', params: { address: mint } })

export function GuardFeatureAlerts() {
  const { account, connect } = useMobileWallet()
  const wallet = account ? String(account.address) : null
  const watches = useWatches(wallet)
  const alerts = useAlerts(wallet)

  if (!wallet) {
    return (
      <ShellUiPage centered>
        <Text className="text-center text-base text-neutral-600 dark:text-neutral-300">
          Connect your wallet to watch tokens and get alerts when their risk changes.
        </Text>
        <WalletUiConnectButton connect={connect} size="lg">
          Connect Wallet
        </WalletUiConnectButton>
      </ShellUiPage>
    )
  }

  return (
    <ShellUiPage>
      <Card className="gap-1 p-4">
        <Card.Title className="text-xl font-bold">Watching</Card.Title>
        {watches.data?.length ? (
          watches.data.map((w) => {
            const v = w.last ? VERDICT_STYLE[w.last.verdict] : null
            return (
              <Pressable className="flex-row items-center gap-3 border-b border-neutral-200 py-3 dark:border-neutral-800" key={w.mint} onPress={() => open(w.mint)}>
                <Ionicons color={v?.color ?? '#6B7280'} name={v?.icon ?? 'time-outline'} size={20} />
                <Text className="flex-1 text-base font-semibold text-neutral-900 dark:text-white">{w.symbol ?? shortAddress(w.mint)}</Text>
                <Text className="text-xs" style={{ color: v?.color ?? '#6B7280' }}>
                  {v?.title ?? 'First check pending'}
                </Text>
                <Ionicons color="#9CA3AF" name="chevron-forward" size={16} />
              </Pressable>
            )
          })
        ) : (
          <Text className="py-3 text-sm text-neutral-500">
            Nothing yet. Open any token&apos;s risk card and tap &quot;Watch &amp; alert me&quot;.
          </Text>
        )}
        <Text className="pt-2 text-xs text-neutral-500">Re-checked every 2 minutes with fresh CoinGecko and on-chain data.</Text>
      </Card>

      <Card className="gap-1 p-4">
        <Card.Title className="text-xl font-bold">Alerts</Card.Title>
        {alerts.data?.length ? (
          alerts.data.map((a) => (
            <Pressable className="gap-1 border-b border-neutral-200 py-3 dark:border-neutral-800" key={a.id} onPress={() => open(a.mint)}>
              <Text className="text-base font-semibold text-neutral-900 dark:text-white">{a.title}</Text>
              <Text className="text-sm text-neutral-600 dark:text-neutral-300">{a.body}</Text>
              <Text className="text-xs text-neutral-500">{new Date(a.at).toLocaleString()}</Text>
            </Pressable>
          ))
        ) : (
          <Text className="py-3 text-sm text-neutral-500">No alerts. TailGuard will notify you if a watched token&apos;s risk rises.</Text>
        )}
      </Card>
    </ShellUiPage>
  )
}

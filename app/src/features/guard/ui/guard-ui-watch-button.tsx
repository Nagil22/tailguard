import Ionicons from '@expo/vector-icons/Ionicons'
import { useMobileWallet } from '@wallet-ui/react-native-kit'
import { Button } from 'heroui-native/button'
import { Text, View } from 'react-native'

import { useToggleWatch, useWatches } from '../data-access/use-watch'

/** Watch / stop watching a token. Asks the wallet to sign a free message; no transaction. */
export function GuardUiWatchButton({ mint, symbol }: { mint: string; symbol: string | null }) {
  const { account } = useMobileWallet()
  const wallet = account ? String(account.address) : null
  const watches = useWatches(wallet)
  const toggle = useToggleWatch()
  const watching = !!watches.data?.some((w) => w.mint === mint)

  return (
    <View className="gap-1">
      <Button
        isDisabled={toggle.isPending}
        onPress={() => toggle.mutate({ action: watching ? 'unwatch' : 'watch', mint, symbol })}
        variant={watching ? 'outline' : 'primary'}
      >
        <View className="flex-row items-center gap-2">
          <Ionicons color={watching ? '#6B7280' : '#fff'} name={watching ? 'notifications-off-outline' : 'notifications-outline'} size={18} />
          <Button.Label>{toggle.isPending ? 'Confirm in your wallet…' : watching ? 'Stop watching' : 'Watch & alert me'}</Button.Label>
        </View>
      </Button>
      <Text className="text-center text-xs text-neutral-500">
        {toggle.isError
          ? (toggle.error as Error).message
          : watching
            ? 'You’ll get a notification if this token’s risk rises or it drops 20%.'
            : 'Your wallet signs a short message to prove it’s you. Free, no transaction.'}
      </Text>
    </View>
  )
}

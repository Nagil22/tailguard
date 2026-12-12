import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useMobileWallet } from '@wallet-ui/react-native-kit'

import { enableAlertNotifications } from './alerts-background'
import { fetchAlerts, fetchWatches, signedWatch, type WatchAction } from './watch-api'

export function useWatches(wallet: string | null) {
  return useQuery({ queryKey: ['watches', wallet], queryFn: () => fetchWatches(wallet!), enabled: !!wallet, refetchInterval: 60_000 })
}

export function useAlerts(wallet: string | null) {
  return useQuery({ queryKey: ['alerts', wallet], queryFn: () => fetchAlerts(wallet!), enabled: !!wallet, refetchInterval: 60_000 })
}

export function useToggleWatch() {
  const { account, connect, signMessages } = useMobileWallet()
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ action, mint, symbol }: { action: WatchAction; mint: string; symbol: string | null }) => {
      const acct = account ?? (await connect())
      const wallet = String(acct.address)
      const watches = await signedWatch({ action, mint, symbol, wallet, signMessages })
      if (action === 'watch') await enableAlertNotifications(wallet)
      return { wallet, watches }
    },
    onSuccess: ({ wallet, watches }) => qc.setQueryData(['watches', wallet], watches),
  })
}

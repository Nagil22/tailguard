import * as BackgroundTask from 'expo-background-task'
import * as Notifications from 'expo-notifications'
import * as TaskManager from 'expo-task-manager'
import { createMMKV } from 'react-native-mmkv'

import { fetchAlerts } from './watch-api'

/**
 * Background alert check. Android wakes the app roughly every 15 minutes (the OS
 * decides exactly when); we ask the TailGuard server for new alerts and show
 * them as local notifications. No push service or extra keys are needed.
 */
const TASK = 'tailguard-alerts'
const storage = createMMKV({ id: 'tailguard' })
const WALLET_KEY = 'alerts:wallet'
const SINCE_KEY = 'alerts:since'

Notifications.setNotificationHandler({
  handleNotification: async () => ({ shouldPlaySound: true, shouldSetBadge: false, shouldShowBanner: true, shouldShowList: true }),
})

export async function checkAlertsNow(): Promise<number> {
  const wallet = storage.getString(WALLET_KEY)
  if (!wallet) return 0
  const since = storage.getString(SINCE_KEY) ?? new Date().toISOString()
  const alerts = await fetchAlerts(wallet, since)
  for (const a of alerts.slice(0, 5)) {
    await Notifications.scheduleNotificationAsync({
      content: { title: a.title, body: a.body, data: { url: `tailguard://?address=${a.mint}` } },
      trigger: null,
    })
  }
  if (alerts.length) storage.set(SINCE_KEY, alerts[0].at)
  return alerts.length
}

TaskManager.defineTask(TASK, async () => {
  try {
    await checkAlertsNow()
    return BackgroundTask.BackgroundTaskResult.Success
  } catch {
    return BackgroundTask.BackgroundTaskResult.Failed
  }
})

/** Called after the first successful watch: asks for notification permission and starts the background check. */
export async function enableAlertNotifications(wallet: string): Promise<boolean> {
  storage.set(WALLET_KEY, wallet)
  if (!storage.getString(SINCE_KEY)) storage.set(SINCE_KEY, new Date().toISOString())
  const perm = await Notifications.requestPermissionsAsync()
  if (!perm.granted) return false
  try {
    if (!(await TaskManager.isTaskRegisteredAsync(TASK))) {
      await BackgroundTask.registerTaskAsync(TASK, { minimumInterval: 15 })
    }
  } catch {
    // Background tasks unavailable (e.g. emulator restrictions): in-app alerts still work.
  }
  return true
}

/** The token address of the alert notification the user last tapped, with its id so each tap is handled once. */
export function useTappedAlert(): { id: string; mint: string } | null {
  const last = Notifications.useLastNotificationResponse()
  const url = last?.notification.request.content.data?.url
  const mint = typeof url === 'string' ? (url.match(/address=([1-9A-HJ-NP-Za-km-z]{32,44})/)?.[1] ?? null) : null
  return last && mint ? { id: last.notification.request.identifier, mint } : null
}

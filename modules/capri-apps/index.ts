import { Platform } from 'react-native'
import { requireOptionalNativeModule } from 'expo-modules-core'

export interface LaunchableApp {
  label: string
  packageName: string
}

interface CapriAppsNative {
  listLaunchableApps(): Promise<LaunchableApp[]>
  openApp(packageName: string): boolean
  isInstalled(packageName: string): boolean
  setTimer(seconds: number, label: string | null): boolean
  setAlarm(hour: number, minutes: number, label: string | null): boolean
  playFromSearch(query: string, packageName: string): boolean
}

/** Android only. Missing on iOS, on the web and in Expo Go: every call then answers "can't" */
const native = Platform.OS === 'android' ? requireOptionalNativeModule<CapriAppsNative>('CapriApps') : null

export const hasNativeApps = !!native

export async function listLaunchableApps(): Promise<LaunchableApp[]> {
  if (!native) return []
  try {
    return await native.listLaunchableApps()
  } catch {
    return []
  }
}

export function openAndroidApp(packageName: string): boolean {
  try {
    return native?.openApp(packageName) ?? false
  } catch {
    return false
  }
}

export function isAndroidAppInstalled(packageName: string): boolean {
  try {
    return native?.isInstalled(packageName) ?? false
  } catch {
    return false
  }
}

export function setAndroidTimer(seconds: number, label?: string): boolean {
  try {
    return native?.setTimer(Math.round(seconds), label ?? null) ?? false
  } catch {
    return false
  }
}

export function setAndroidAlarm(hour: number, minutes: number, label?: string): boolean {
  try {
    return native?.setAlarm(hour, minutes, label ?? null) ?? false
  } catch {
    return false
  }
}

/** Asks a music app (by package) to play the best match for the query: false if it can't */
export function playFromSearch(query: string, packageName: string): boolean {
  try {
    return native?.playFromSearch(query, packageName) ?? false
  } catch {
    return false
  }
}

/**
 * Updates like on the desktop: the latest release on GitHub, its APK downloaded and handed to
 * Android's installer (the user confirms there). Android only; iOS updates come from the store.
 */
import { Platform } from 'react-native'
import { File, Paths } from 'expo-file-system'
import { startActivityAsync } from 'expo-intent-launcher'

const appJson = require('../../app.json') as { expo: { version: string } }

/** Where Capri Mobile's releases are published */
export const UPDATE_REPO = 'nunezValen/CapriMobile'

export const currentVersion = (): string => appJson.expo.version

export interface Release {
  version: string
  apkUrl: string
  sizeMb: number
  notes: string
}

function newer(a: string, b: string): boolean {
  const pa = a.replace(/^v/, '').split('.').map((n) => parseInt(n, 10) || 0)
  const pb = b.replace(/^v/, '').split('.').map((n) => parseInt(n, 10) || 0)
  for (let i = 0; i < 3; i++) {
    if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) > (pb[i] || 0)
  }
  return false
}

/** The newer release, or null when this one is the latest (or the check failed: `error` says why) */
export async function checkForUpdate(): Promise<{ release: Release | null; error?: string }> {
  if (Platform.OS !== 'android') return { release: null, error: 'platform' }
  try {
    const res = await fetch(`https://api.github.com/repos/${UPDATE_REPO}/releases/latest`, { headers: { Accept: 'application/vnd.github+json' } })
    if (res.status === 404) return { release: null, error: 'no-releases' }
    if (!res.ok) return { release: null, error: `HTTP ${res.status}` }
    const data = (await res.json()) as { tag_name?: string; body?: string; assets?: { name: string; browser_download_url: string; size: number }[] }
    const version = String(data.tag_name || '').replace(/^v/, '')
    const apk = (data.assets || []).find((a) => a.name.toLowerCase().endsWith('.apk'))
    console.log(`[update] latest ${version || '?'}${apk ? '' : ' (no apk)'}, mine ${currentVersion()}`)
    if (!version || !apk || !newer(version, currentVersion())) return { release: null }
    return { release: { version, apkUrl: apk.browser_download_url, sizeMb: Math.round(apk.size / 1e6), notes: String(data.body || '').slice(0, 600) } }
  } catch (err) {
    console.warn('[update] check failed', err)
    return { release: null, error: err instanceof Error ? err.message : String(err) }
  }
}

/** Downloads the APK and opens Android's installer */
export async function installUpdate(release: Release, onProgress?: (p: number) => void): Promise<void> {
  const target = new File(Paths.cache, `capri-mobile-${release.version}.apk`)
  if (target.exists) target.delete()
  await File.downloadFileAsync(release.apkUrl, target, {
    onProgress: ({ bytesWritten, totalBytes }) => onProgress?.(totalBytes > 0 ? bytesWritten / totalBytes : 0)
  })
  await startActivityAsync('android.intent.action.VIEW', {
    data: target.contentUri,
    type: 'application/vnd.android.package-archive',
    // FLAG_GRANT_READ_URI_PERMISSION: the installer may read the file
    flags: 1
  })
}

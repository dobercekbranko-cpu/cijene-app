import { useSyncExternalStore } from 'react'
import { isNative } from './native'

// A new version of the web app installs itself in the background. A page that is already open goes
// on with the old files until it is loaded again, so the person is told and chooses when. Only a
// screen whose old file is gone, and so cannot open at all, loads the page again by itself.

let ready = false
const listeners = new Set<() => void>()
const RELOADED = 'cijene-ponovno-ucitano'
const HOUR = 3600 * 1000

export const reloadPage = () => window.location.reload()

/** One new load for a missing file; a second one within half a minute would only go round in circles. */
export function reloadOnce(reload = reloadPage, now = Date.now()): boolean {
  try {
    if (now - Number(sessionStorage.getItem(RELOADED) ?? 0) < 30_000) return false
    sessionStorage.setItem(RELOADED, String(now))
  } catch {
    return false
  }
  reload()
  return true
}

export function watchForUpdate() {
  const sw = navigator.serviceWorker
  if (isNative || !sw) return
  if (typeof caches !== 'undefined') void caches.delete('api').catch(() => {}) // saved answers of older versions
  window.addEventListener('vite:preloadError', (e) => {
    if (ready && reloadOnce()) e.preventDefault()
  })
  let had = !!sw.controller // the very first visit is no update
  sw.addEventListener('controllerchange', () => {
    if (had) {
      ready = true
      listeners.forEach((l) => l())
    }
    had = true
  })
  // An app left open for days would never ask by itself.
  let asked = Date.now()
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible' || Date.now() - asked < HOUR) return
    asked = Date.now()
    sw.getRegistration().then((r) => r?.update()).catch(() => {})
  })
}

/** True when a newer version is on the device and this page still runs the old one. */
export function useUpdateReady(): boolean {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    () => ready,
  )
}

import { useSyncExternalStore } from 'react'

// Chrome/Android fire "beforeinstallprompt" once; keep it so the install button can use it later.
interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}

let deferred: BeforeInstallPromptEvent | null = null
let installed = false
const listeners = new Set<() => void>()
const emit = () => listeners.forEach((l) => l())

export function listenForInstall() {
  if (typeof window === 'undefined') return
  installed = window.matchMedia?.('(display-mode: standalone)').matches ?? false
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault()
    deferred = e as BeforeInstallPromptEvent
    emit()
  })
  window.addEventListener('appinstalled', () => {
    installed = true
    deferred = null
    emit()
  })
}

type InstallState = 'installed' | 'available' | 'manual'
let snapshot: InstallState = 'manual'
function getState(): InstallState {
  const next: InstallState = installed ? 'installed' : deferred ? 'available' : 'manual'
  if (next !== snapshot) snapshot = next
  return snapshot
}

export function useInstall() {
  const state = useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    getState,
    getState,
  )
  async function install() {
    if (!deferred) return
    await deferred.prompt()
    const choice = await deferred.userChoice
    if (choice.outcome === 'accepted') installed = true
    deferred = null
    emit()
  }
  return { state, install }
}

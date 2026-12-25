import type { Theme } from '../storage/profileStore'

const dark = () => typeof matchMedia === 'function' && matchMedia('(prefers-color-scheme: dark)').matches

/** Puts the chosen look on the page; "auto" follows the device, also when it changes. Returns a stop. */
export function applyTheme(theme: Theme): () => void {
  const set = () => {
    const now = theme === 'dark' || (theme === 'auto' && dark()) ? 'dark' : 'light'
    document.documentElement.dataset.theme = now
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', now === 'dark' ? '#15242e' : '#102a43')
  }
  set()
  if (theme !== 'auto' || typeof matchMedia !== 'function') return () => {}
  const q = matchMedia('(prefers-color-scheme: dark)')
  q.addEventListener('change', set)
  return () => q.removeEventListener('change', set)
}

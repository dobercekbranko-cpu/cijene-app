import { useState } from 'react'
import { encodeList, publicUrl } from '../lib/share'
import { nativeShare } from '../lib/native'
import type { ListItem } from '../lib/basket'

/** Send the basket to someone as a link. The list is inside the link; no server keeps it. */
export function ShareButton({ items }: { items: ListItem[] }) {
  const [message, setMessage] = useState<string | null>(null)
  const base = publicUrl(window.location, import.meta.env.VITE_PUBLIC_URL as string | undefined)
  if (!base || !items.length) return null

  async function share() {
    const url = `${base}#/popis/${encodeList(items)}`
    setMessage(null)
    if (await nativeShare('Moj popis za kupnju:', url)) return
    if (navigator.share) {
      try {
        await navigator.share({ title: 'Popis za kupnju', text: 'Moj popis za kupnju:', url })
        return
      } catch (e) {
        if ((e as Error)?.name === 'AbortError') return // the person closed the share sheet
      }
    }
    try {
      await navigator.clipboard.writeText(url)
      setMessage('Poveznica je kopirana. Zalijepite je u poruku.')
    } catch {
      setMessage('Poveznicu nije moguće kopirati na ovom uređaju.')
    }
  }

  return (
    <div>
      <button type="button" onClick={share} className="min-h-12 w-full rounded-lg border-2 border-sea px-4 font-semibold text-sea hover:bg-sea-wash">
        Podijeli popis
      </button>
      <p role="status" className={message ? 'mt-1 text-sm text-ink-soft' : 'sr-only'}>
        {message}
      </p>
    </div>
  )
}

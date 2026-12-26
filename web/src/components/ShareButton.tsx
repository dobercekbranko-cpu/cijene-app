import { useState } from 'react'
import { listAsText, publicUrl, shareLink } from '../lib/share'
import { nativeShare } from '../lib/native'
import type { ListItem } from '../lib/basket'

/** Send the list to someone as text with a link. The list is inside the link; no server keeps it. */
export function ShareButton({ items, name = '' }: { items: ListItem[]; name?: string }) {
  const [message, setMessage] = useState<string | null>(null)
  const base = publicUrl(window.location, import.meta.env.VITE_PUBLIC_URL as string | undefined)
  if (!base || !items.length) return null

  async function share() {
    // A list too long for a link goes as text, which can be pasted into the app.
    const url = shareLink(base!, items, name) ?? base!
    const text = listAsText(items, name || 'Popis za kupnju')
    setMessage(null)
    if (await nativeShare(text, url)) return
    if (navigator.share) {
      try {
        await navigator.share({ title: 'Popis za kupnju', text, url })
        return
      } catch (e) {
        if ((e as Error)?.name === 'AbortError') return // the person closed the share sheet
      }
    }
    try {
      await navigator.clipboard.writeText(`${text}\n\n${url}`)
      setMessage('Popis i poveznica su kopirani. Zalijepite ih u poruku.')
    } catch {
      setMessage('Popis nije moguće kopirati na ovom uređaju.')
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

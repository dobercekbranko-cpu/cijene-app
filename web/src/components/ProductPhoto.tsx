import { useState } from 'react'
import { Pack } from './Pack'

interface Pictured {
  name: string
  brand: string | null
  unit: string | null
  image_url: string | null
  thumb_url?: string | null
  /** Must be shown next to a large photo, e.g. "Open Food Facts (CC BY-SA)". */
  image_credit?: string | null
  /** Page the photo came from; the credit links there. */
  image_source_page?: string | null
}

/**
 * The product standing on a shelf: its photo, or a drawn pack when there is none, it fails to load,
 * or it is still on its way (the photo site can be slow for minutes). Always decorative for screen readers, because the name stands beside it.
 */
export function ProductPicture({ p, className = 'h-16 w-14', large = false }: { p: Pictured; className?: string; large?: boolean }) {
  const [failed, setFailed] = useState(false)
  const [loaded, setLoaded] = useState(false)
  const src = large ? p.image_url : (p.thumb_url ?? p.image_url)
  if (!src || failed) return <Pack name={p.name} brand={p.brand} unit={p.unit} className={`shrink-0 ${className}`} />
  return (
    <span className={`relative block shrink-0 ${className}`}>
      {!loaded && <Pack name={p.name} brand={p.brand} unit={p.unit} className="absolute inset-0 size-full" />}
      <img
        src={src}
        alt=""
        loading="lazy"
        onLoad={() => setLoaded(true)}
        onError={() => setFailed(true)}
        className={`photo absolute inset-0 size-full object-contain object-bottom mix-blend-multiply ${loaded ? '' : 'opacity-0'}`}
      />
    </span>
  )
}

/** "Fotografija: Open Food Facts (CC BY-SA)", linked to where the photo came from. */
export function PhotoCredit({ p, className = '' }: { p: Pictured; className?: string }) {
  if (!p.image_url || !p.image_credit) return null
  return (
    <p className={`text-xs text-ink-soft ${className}`}>
      Fotografija:{' '}
      {p.image_source_page ? (
        <a href={p.image_source_page} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2">
          {p.image_credit}
          <span className="sr-only"> (otvara se u novom prozoru)</span>
        </a>
      ) : (
        p.image_credit
      )}
    </p>
  )
}

import { useState } from 'react'

/**
 * A product photo with its required credit (e.g. "Open Food Facts, CC BY-SA").
 * Shows nothing when there is no photo or it fails to load. The photo is decorative
 * for screen readers (the product name is always next to it); the credit is read out.
 */
export function ProductPhoto({
  src,
  credit,
  sourcePage,
  size = 'lg',
  className = '',
}: {
  src: string | null | undefined
  credit: string | null | undefined
  /** Where the photo came from; the credit links there. */
  sourcePage?: string | null
  size?: 'sm' | 'lg'
  className?: string
}) {
  const [failed, setFailed] = useState(false)
  if (!src || failed) return null
  if (size === 'sm') {
    return (
      <img
        src={src}
        alt=""
        loading="lazy"
        onError={() => setFailed(true)}
        className={`size-14 shrink-0 rounded-lg border border-line bg-card object-contain ${className}`}
      />
    )
  }
  return (
    <figure className={`flex items-end gap-3 ${className}`}>
      <img
        src={src}
        alt=""
        loading="lazy"
        onError={() => setFailed(true)}
        className="size-28 shrink-0 rounded-xl border border-line bg-card object-contain"
      />
      {credit && (
        <figcaption className="pb-1 text-xs text-ink-soft">
          Fotografija:{' '}
          {sourcePage ? (
            <a href={sourcePage} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2">
              {credit}
              <span className="sr-only"> (otvara se u novom prozoru)</span>
            </a>
          ) : (
            credit
          )}
        </figcaption>
      )}
    </figure>
  )
}

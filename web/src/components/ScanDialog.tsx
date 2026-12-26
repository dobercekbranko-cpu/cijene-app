import { useEffect, useRef, useState } from 'react'

/** True when this device can give the page a camera picture. */
export const canScan = () => typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia

/** Digits of a product barcode (EAN-8, UPC-A, EAN-13), or null for anything else the reader sees. */
export function productCode(text: string): string | null {
  return /^(\d{8}|\d{12,13})$/.test(text) ? text : null
}

type State = 'starting' | 'looking' | 'refused' | 'failed'

/**
 * Reads a product barcode with the camera. The reader itself is a separate file, loaded only when
 * someone opens this. Every state is spoken: people who cannot see the picture still know whether
 * the camera is on, and the phone buzzes when a code is read.
 */
export function ScanDialog({ open, onClose, onCode, card = false }: { open: boolean; onClose: () => void; onCode: (code: string) => void; /** A loyalty card: any kind of barcode, not only products. */ card?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null)
  const video = useRef<HTMLVideoElement>(null)
  const [state, setState] = useState<State>('starting')
  const done = useRef(onCode)
  done.current = onCode

  useEffect(() => {
    const d = ref.current
    if (!d) return
    if (open && !d.open) d.showModal()
    if (!open && d.open) d.close()
  }, [open])

  useEffect(() => {
    if (!open) return
    let ended = false
    let stop: (() => void) | null = null
    setState('starting')
    ;(async () => {
      try {
        const [{ BrowserMultiFormatOneDReader }, { BarcodeFormat, DecodeHintType }] = await Promise.all([
          import('@zxing/browser'),
          import('@zxing/library'),
        ])
        if (ended || !video.current) return
        const hints = new Map<number, unknown>([
          [DecodeHintType.POSSIBLE_FORMATS, [BarcodeFormat.EAN_13, BarcodeFormat.EAN_8, BarcodeFormat.UPC_A, ...(card ? [BarcodeFormat.CODE_128, BarcodeFormat.CODE_39, BarcodeFormat.ITF] : [])]],
          [DecodeHintType.TRY_HARDER, true],
        ])
        const reader = new BrowserMultiFormatOneDReader(hints)
        const controls = await reader.decodeFromConstraints(
          { video: { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 720 } } },
          video.current,
          (result, _err, c) => {
            const code = result && (card ? result.getText() : productCode(result.getText()))
            if (!code || ended) return
            ended = true
            c.stop()
            navigator.vibrate?.(120)
            done.current(code)
          },
        )
        // Closed while the person was still answering the camera question.
        if (ended) controls.stop()
        else {
          stop = () => controls.stop()
          setState('looking')
        }
      } catch (e) {
        if (!ended) setState((e as Error)?.name === 'NotAllowedError' ? 'refused' : 'failed')
      }
    })()
    return () => {
      ended = true
      stop?.()
    }
  }, [open, card])

  return (
    <dialog
      ref={ref}
      onClose={onClose}
      aria-labelledby="scan-h"
      className="m-0 mt-auto w-full max-w-none rounded-t-2xl bg-card p-0 text-ink shadow-2xl sm:m-auto sm:max-w-md sm:rounded-2xl"
    >
      <div className="flex flex-col gap-4 p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))]">
        <h2 id="scan-h" className="h-part !text-[2.1rem]">
          {card ? 'Skeniraj karticu' : 'Skeniraj barkod'}
        </h2>
        {(state === 'starting' || state === 'looking') && (
          <video ref={video} muted playsInline aria-hidden="true" className="aspect-4/3 w-full rounded-lg bg-ink object-cover" />
        )}
        <p role="status" className={state === 'refused' || state === 'failed' ? 'text-miss' : 'text-ink-soft'}>
          {state === 'starting' && 'Uključujem kameru…'}
          {state === 'looking' &&
            `Kamera je uključena. Držite ${card ? 'karticu' : 'proizvod'} dvadesetak centimetara od telefona i polako ${card ? 'je' : 'ga'} okrećite dok telefon ne zavibrira.`}
          {state === 'refused' && 'Pristup kameri je odbijen. Dopustite ga u postavkama preglednika ili upišite broj ispod barkoda.'}
          {state === 'failed' && 'Kamera se ne može uključiti. Upišite broj ispod barkoda.'}
        </p>
        <button type="button" onClick={onClose} className="min-h-12 rounded-lg border-2 border-sea px-4 font-semibold text-sea hover:bg-sea-wash">
          Zatvori
        </button>
      </div>
    </dialog>
  )
}

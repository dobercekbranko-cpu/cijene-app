import { isNative } from './native'

// A .txt file, because that is the kind every browser and phone lets a page share and open again.
const asFile = (name: string, text: string) => new File([text], name, { type: 'text/plain' })

/** True when this device can hand a file (or, in the Android app, a text) to other apps. */
export function canShareFile(name: string): boolean {
  if (isNative) return true
  try {
    return !!navigator.share && !!navigator.canShare?.({ files: [asFile(name, 'x')] })
  } catch {
    return false
  }
}

/** Opens the share sheet. False when nothing opened. */
export async function shareFile(name: string, text: string, title: string): Promise<boolean> {
  try {
    if (isNative) {
      const { Share } = await import('@capacitor/share')
      await Share.share({ title, text, dialogTitle: title })
    } else await navigator.share({ files: [asFile(name, text)], title })
    return true
  } catch (e) {
    return (e as Error)?.name === 'AbortError' || /cancel/i.test((e as Error)?.message ?? '') // the person closed it
  }
}

/** Saves a file to the device's downloads. Browsers only: the Android app has the share sheet. */
export function downloadFile(name: string, text: string) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(asFile(name, text))
  a.download = name
  document.body.append(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000)
}

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    return false
  }
}

/** True in the Android app, false in a browser. Set when the app is built (npm run build:android). */
export const isNative = import.meta.env.VITE_NATIVE === '1'

/** The phone's back button: closes an open window first, then goes back a screen, then leaves the app. */
export async function listenForBack() {
  if (!isNative) return
  const { App } = await import('@capacitor/app')
  await App.addListener('backButton', ({ canGoBack }) => {
    const open = [...document.querySelectorAll('dialog')].reverse().find((d) => d.open)
    if (open) open.close()
    else if (canGoBack && !/^#?\/?$/.test(window.location.hash)) window.history.back()
    else void App.minimizeApp()
  })
}

/** The phone's own share sheet; a web page inside an app has none. False when it is not there. */
export async function nativeShare(text: string, url: string): Promise<boolean> {
  if (!isNative) return false
  const { Share } = await import('@capacitor/share')
  try {
    await Share.share({ title: 'Popis za kupnju', text, url, dialogTitle: 'Podijeli popis' })
  } catch {
    /* the person closed the share sheet */
  }
  return true
}

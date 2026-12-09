import { Browser } from '@capacitor/browser'
import { Capacitor } from '@capacitor/core'

export function isAndroidApp(): boolean {
  return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android'
}

export function checkoutClient(): 'android' | 'web' {
  return isAndroidApp() ? 'android' : 'web'
}

export async function openStripeCheckout(url: string): Promise<void> {
  if (isAndroidApp()) {
    try {
      await Browser.open({ url })
    } catch {
      // Some Android wrappers do not expose the Browser plugin at runtime.
      // Continue in the WebView so checkout is still reachable in the APK/AAB.
      window.location.assign(url)
    }
    return
  }
  window.location.assign(url)
}

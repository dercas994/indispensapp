/*
 * Installazione come app (PWA).
 *  - Android / Chrome / Edge: il browser offre "beforeinstallprompt", lo teniamo per il nostro bottone.
 *  - iPhone / iPad: nessuna richiesta automatica, si spiega Condividi → Aggiungi alla schermata Home.
 */
export interface InstallPrompt extends Event { prompt: () => Promise<void>; userChoice?: Promise<{ outcome: string }> }

let deferred: InstallPrompt | null = null
addEventListener('beforeinstallprompt', e => {
  e.preventDefault(); deferred = e as InstallPrompt
  dispatchEvent(new Event('installprompt-ready'))
})
addEventListener('appinstalled', () => { deferred = null; dispatchEvent(new Event('installprompt-ready')) })

export const getPrompt = () => deferred
export const isIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
export const isStandalone = () => matchMedia('(display-mode: standalone)').matches || (navigator as unknown as { standalone?: boolean }).standalone === true
export const isMobile = () => isIOS() || /android/i.test(navigator.userAgent)

export async function runPrompt(): Promise<boolean> {
  if (!deferred) return false
  await deferred.prompt()
  const r = await deferred.userChoice?.catch(() => null)
  deferred = null
  dispatchEvent(new Event('installprompt-ready'))
  return r?.outcome === 'accepted'
}

const KEY = 'indispensapp:install-later'
export function snoozed() {
  try { return Number(localStorage.getItem(KEY) ?? 0) > Date.now() } catch { return false }
}
export function snooze(days = 7) {
  try { localStorage.setItem(KEY, String(Date.now() + days * 86400_000)) } catch { /* niente */ }
}

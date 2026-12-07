import { supabase } from './supabase'

/*
 * Notifiche web push: Android (Chrome), computer, e iPhone con l'app aggiunta alla schermata Home.
 * Il dispositivo si iscrive con la chiave pubblica del server e l'iscrizione finisce in push_subscriptions.
 */
export type PushState = 'unsupported' | 'ios-install' | 'denied' | 'off' | 'on'

export const isIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
export const isStandalone = () => matchMedia('(display-mode: standalone)').matches || (navigator as unknown as { standalone?: boolean }).standalone === true
const supported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window

async function registration() {
  const r = await navigator.serviceWorker.getRegistration()
  if (r) return r
  await navigator.serviceWorker.register('./sw.js')
  return navigator.serviceWorker.ready
}

export async function pushState(): Promise<PushState> {
  if (!supported()) return isIOS() && !isStandalone() ? 'ios-install' : 'unsupported'
  if (Notification.permission === 'denied') return 'denied'
  const reg = await navigator.serviceWorker.getRegistration()
  const sub = await reg?.pushManager.getSubscription()
  return sub && Notification.permission === 'granted' ? 'on' : 'off'
}

function keyBytes(b64: string) {
  const t = b64.replace(/-/g, '+').replace(/_/g, '/')
  const bin = atob(t + '='.repeat((4 - (t.length % 4)) % 4))
  return Uint8Array.from(bin, c => c.charCodeAt(0))
}

function label() {
  const ua = navigator.userAgent
  const dev = /iphone/i.test(ua) ? 'iPhone' : /ipad/i.test(ua) ? 'iPad' : /android/i.test(ua) ? 'Android' : /mac/i.test(ua) ? 'Mac' : /windows/i.test(ua) ? 'Windows' : 'Dispositivo'
  const br = /edg\//i.test(ua) ? 'Edge' : /firefox/i.test(ua) ? 'Firefox' : /chrome|crios/i.test(ua) ? 'Chrome' : /safari/i.test(ua) ? 'Safari' : 'browser'
  return `${dev}, ${br}`
}

export async function enablePush() {
  if (!supported()) throw new Error(isIOS() ? 'Su iPhone prima aggiungi l’app alla schermata Home e aprila da lì.' : 'Questo browser non supporta le notifiche.')
  const perm = await Notification.requestPermission()
  if (perm !== 'granted') throw new Error('Permesso negato: puoi riattivarlo dalle impostazioni del browser.')
  const { data, error } = await supabase.functions.invoke('push', { body: { action: 'key' } })
  if (error || !data?.key) throw new Error('Il server delle notifiche non risponde, riprova tra poco.')
  const reg = await registration()
  let sub = await reg.pushManager.getSubscription()
  if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(data.key) })
  const j = sub.toJSON() as { endpoint: string; keys?: { p256dh?: string; auth?: string } }
  const { data: u } = await supabase.auth.getUser()
  const { error: e2 } = await supabase.from('push_subscriptions').upsert({
    user_id: u.user!.id, kind: 'web', endpoint: j.endpoint, p256dh: j.keys?.p256dh ?? null, auth: j.keys?.auth ?? null, label: label(),
  }, { onConflict: 'endpoint' })
  if (e2) throw e2
}

export async function disablePush() {
  const reg = await navigator.serviceWorker.getRegistration()
  const sub = await reg?.pushManager.getSubscription()
  if (sub) {
    await supabase.from('push_subscriptions').delete().eq('endpoint', sub.endpoint)
    await sub.unsubscribe()
  }
}

export async function testPush(): Promise<number> {
  const { data, error } = await supabase.functions.invoke('push', { body: { action: 'test' } })
  if (error) throw error
  return (data?.sent as number) ?? 0
}

import { Capacitor, CapacitorHttp, registerPlugin } from '@capacitor/core'
import { App } from '@capacitor/app'
import { Share } from '@capacitor/share'
import { LocalNotifications } from '@capacitor/local-notifications'
import type { Snapshot } from './model'
import { key, tradingEnd } from './util'
export const native = Capacitor.getPlatform() === 'android'
export const production = 'https://orbitpmm.vercel.app'
export const origin = native ? production : (globalThis.location?.origin ?? production)
export const linkBase = origin + (native ? '/' : (globalThis.location?.pathname ?? '/'))
export const device = registerPlugin<{
  ready(): Promise<void>
  wallet(args: {
    operation: 'unlock' | 'transaction' | 'social'
    digest?: string
    expected?: string
  }): Promise<{ publicKey: string; signature?: string }>
  shareCard(args: { png: string; text: string }): Promise<void>
  watch(args: {
    enabled: boolean
    address: string
    follows: string
    targets: string
    reminders: string
    cursor: string
  }): Promise<void>
}>('OrbitDevice')
export function routeFromLink(value: string) {
  try {
    const url = new URL(value)
    if (
      url.origin === production &&
      url.pathname === '/' &&
      /^#(home|markets|activity|portfolio|profile|v4|traders|market|feed)(\/[A-Za-z0-9_-]+)*$/.test(
        url.hash,
      )
    )
      return url.hash
  } catch {}
  return ''
}
export async function socialRequest(path: string, init: RequestInit) {
  if (!native) return fetch(path, init)
  // Preserve exact serialized action order for wallet message verification.
  const r = await CapacitorHttp.request({
    url: production + path,
    method: init.method || 'GET',
    headers: { 'Content-Type': 'application/json', Origin: production },
    data: init.body as string | undefined,
    connectTimeout: 12000,
    readTimeout: 22000,
    responseType: 'json',
    disableRedirects: true,
  })
  return new Response(typeof r.data === 'string' ? r.data : JSON.stringify(r.data), {
    status: r.status,
  })
}
export async function shareLink(url: string) {
  await Share.share({ title: 'Orbit PMM', url, dialogTitle: 'Share Orbit' }).catch(() => {})
}
export function startMobile() {
  if (!native) return
  document.documentElement.classList.add('orbitApp')
  const follow = ({ url }: { url: string }) => {
    const path = routeFromLink(url)
    if (path) location.hash = path
  }
  void App.addListener('appUrlOpen', follow)
  void App.getLaunchUrl().then((x) => {
    if (x) follow(x)
  })
  void LocalNotifications.addListener('localNotificationActionPerformed', (event) => {
    const href = event.notification.extra?.href
    if (href) follow({ url: linkBase + href })
  })
  void App.addListener('backButton', ({ canGoBack }) => {
    const dialog = document.querySelector<HTMLDialogElement>('dialog[open]')
    if (dialog) {
      dialog.querySelector<HTMLButtonElement>('[aria-label=Close]')?.click()
      return
    }
    if (canGoBack) history.back()
    else if (location.hash && location.hash !== '#home') location.hash = 'home'
    else void App.minimizeApp()
  })
  const refresh = () => window.dispatchEvent(new Event('focus'))
  void App.addListener('resume', refresh)
  window.addEventListener('online', refresh)
}
const archiveKey = 'orbit:mobile:history:1'
export function readArchive(fallback: Snapshot): Snapshot {
  if (native)
    try {
      const cached = JSON.parse(localStorage.getItem(archiveKey) || 'null')
      if (
        cached &&
        cached.contract === fallback.contract &&
        cached.ledger >= fallback.ledger &&
        Array.isArray(cached.activity) &&
        Array.isArray(cached.markets)
      )
        return { ...cached, source: 'snapshot', positions: [], balance: undefined }
    } catch {}
  return fallback
}
export function cacheHistory(s: Snapshot) {
  if (!native || s.source !== 'live') return
  try {
    localStorage.setItem(
      archiveKey,
      JSON.stringify({
        ...s,
        source: 'snapshot',
        positions: [],
        balance: undefined,
        markets: s.markets.map((m) => ({ ...m, treasury: undefined })),
      }),
    )
  } catch {}
}
export async function mobilePermission() {
  let state = (await LocalNotifications.checkPermissions()).display
  if (state !== 'granted') state = (await LocalNotifications.requestPermissions()).display
  return state === 'granted'
}
export function scheduleWatch(
  enabled: boolean,
  s: Snapshot,
  address: string,
  following: string[],
  targets: string[],
  cursor: number,
) {
  let saved: string[] = []
  try {
    const list = JSON.parse(localStorage.getItem('orbit:saved') || '[]')
    if (Array.isArray(list)) saved = list
  } catch {}
  const reminders = s.markets
    .filter((m) => saved.includes(key(m)) && !m.invalid && !m.result)
    .map((m) => ({ id: key(m), end: tradingEnd(m), title: m.question }))
  return device.watch({
    enabled,
    address,
    follows: following.join(','),
    targets: targets.join(','),
    reminders: JSON.stringify(reminders),
    cursor: String(cursor),
  })
}
export function showDeviceNote(note: { id: string; message: string; href: string }) {
  let id = 3
  for (const c of note.id) id = (Math.imul(id, 31) + c.charCodeAt(0)) & 0x7fffffff
  return LocalNotifications.schedule({
    notifications: [
      { id, title: 'Orbit · Stellar Testnet', body: note.message, extra: { href: note.href } },
    ],
  })
}

// Free browser alerts for visitors who use the web page instead of the app.
import { Platform } from 'react-native';
import { VAPID_PUBLIC_KEY } from './config';
import type { WebPushKeys } from './backend';

function urlBase64ToUint8Array(base64: string): Uint8Array {
  const padded = (base64 + '='.repeat((4 - (base64.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(padded);
  return Uint8Array.from(raw, c => c.charCodeAt(0));
}

function toBase64Url(buf: ArrayBuffer | null): string {
  if (!buf) return '';
  let s = '';
  new Uint8Array(buf).forEach(b => { s += String.fromCharCode(b); });
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** True when this browser can take alerts. iPhones need the page added to the home screen first (iOS 16.4+). */
export function webPushSupport(): { ok: boolean; reason?: string } {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return { ok: false };
  if (!VAPID_PUBLIC_KEY) return { ok: false, reason: 'Browser alerts are not set up yet.' };
  const nav = navigator as Navigator & { standalone?: boolean };
  const isIOS = /iPhone|iPad|iPod/.test(navigator.userAgent);
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) {
    return { ok: false, reason: isIOS ? 'On iPhone, tap Share, then Add to Home Screen, and open the page from there to get alerts.' : 'This browser cannot show alerts. Try Chrome.' };
  }
  if (isIOS && !nav.standalone && !window.matchMedia('(display-mode: standalone)').matches) {
    return { ok: false, reason: 'On iPhone, tap Share, then Add to Home Screen, and open the page from there to get alerts.' };
  }
  return { ok: true };
}

export function registerServiceWorker(): void {
  if (Platform.OS === 'web' && typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
    navigator.serviceWorker.register('/sw.js').catch(() => { /* alerts just won't be offered */ });
  }
}

/** Asks permission and returns the browser's push keys, or a reason it could not. */
export async function getWebPushKeys(): Promise<{ keys?: WebPushKeys; reason?: string }> {
  const support = webPushSupport();
  if (!support.ok) return { reason: support.reason ?? 'Alerts need the app or a browser that supports them.' };
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') return { reason: 'Alerts are blocked for this site. You can allow them in the browser settings.' };
  const reg = await navigator.serviceWorker.register('/sw.js');
  await navigator.serviceWorker.ready;
  const sub = (await reg.pushManager.getSubscription()) ??
    (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(VAPID_PUBLIC_KEY) as BufferSource }));
  const keys = { endpoint: sub.endpoint, p256dh: toBase64Url(sub.getKey('p256dh')), auth: toBase64Url(sub.getKey('auth')) };
  if (!keys.endpoint.startsWith('https://') || !keys.p256dh || !keys.auth) return { reason: 'This browser gave an alert address we cannot use.' };
  return { keys };
}

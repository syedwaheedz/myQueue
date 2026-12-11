// Crash reporting with Sentry. It stays off until EXPO_PUBLIC_SENTRY_DSN is set.
import * as Sentry from '@sentry/react-native';
import { SENTRY_DSN } from './config';

let on = false;

export function startMonitoring(): void {
  if (!SENTRY_DSN || on) return;
  Sentry.init({
    dsn: SENTRY_DSN,
    sendDefaultPii: false, // never send names, phone numbers or IP addresses
    tracesSampleRate: 0.1,
    beforeSend(event) {
      // Token pages carry the token number in the address; keep only the path.
      if (event.request?.url) event.request.url = event.request.url.split('?')[0];
      return event;
    },
  });
  on = true;
}

export function captureError(e: unknown): void {
  if (on) Sentry.captureException(e);
  else console.error(e);
}

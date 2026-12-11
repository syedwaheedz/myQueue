import React, { useEffect } from 'react';
import { Platform } from 'react-native';
import { Stack, router } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import * as Notifications from 'expo-notifications';
import { usePalette } from '../lib/theme';
import { ErrorBoundary } from '../components/ErrorBoundary';
import { startMonitoring } from '../lib/monitoring';
import { registerServiceWorker } from '../lib/webpush';

startMonitoring();

export default function RootLayout() {
  const p = usePalette();

  useEffect(() => {
    registerServiceWorker();
    if (Platform.OS === 'web') return;
    // Tapping a token alert opens that token's live page
    const sub = Notifications.addNotificationResponseReceivedListener(r => {
      const d = r.notification.request.content.data as { slug?: string; code?: string; number?: number } | undefined;
      if (d?.slug && d.code && d.number) router.push({ pathname: '/q/[slug]/[code]', params: { slug: d.slug, code: d.code, t: String(d.number) } });
    });
    return () => sub.remove();
  }, []);

  return (
    <ErrorBoundary>
      <StatusBar style="auto" />
      <Stack screenOptions={{ headerStyle: { backgroundColor: p.bg }, headerTintColor: p.ink, contentStyle: { backgroundColor: p.bg } }}>
        <Stack.Screen name="index" options={{ title: 'myQueue' }} />
        <Stack.Screen name="scan" options={{ title: 'Scan QR code' }} />
        <Stack.Screen name="privacy" options={{ title: 'Privacy' }} />
        <Stack.Screen name="p/[slug]" options={{ title: '' }} />
        <Stack.Screen name="j/[slug]/[code]" options={{ title: 'Join the queue' }} />
        <Stack.Screen name="q/[slug]/index" options={{ title: '' }} />
        <Stack.Screen name="q/[slug]/[code]" options={{ title: 'Live token' }} />
        <Stack.Screen name="staff/index" options={{ title: 'For businesses' }} />
        <Stack.Screen name="staff/[slug]/index" options={{ title: 'Front desk' }} />
        <Stack.Screen name="staff/[slug]/settings" options={{ title: 'Settings' }} />
        <Stack.Screen name="staff/[slug]/report" options={{ title: 'Visit report' }} />
        <Stack.Screen name="board/[slug]" options={{ headerShown: false }} />
        <Stack.Screen name="poster/[slug]/[code]" options={{ title: 'Poster' }} />
      </Stack>
    </ErrorBoundary>
  );
}

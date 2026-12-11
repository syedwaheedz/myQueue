import React from 'react';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { usePalette } from '../lib/theme';

export default function RootLayout() {
  const p = usePalette();
  return (
    <>
      <StatusBar style="auto" />
      <Stack screenOptions={{ headerStyle: { backgroundColor: p.bg }, headerTintColor: p.ink, contentStyle: { backgroundColor: p.bg } }}>
        <Stack.Screen name="index" options={{ title: 'Clinic token' }} />
        <Stack.Screen name="scan" options={{ title: 'Scan clinic QR' }} />
        <Stack.Screen name="q/[slug]" options={{ title: 'Live token' }} />
        <Stack.Screen name="staff/index" options={{ title: 'Clinic staff' }} />
        <Stack.Screen name="staff/[slug]" options={{ title: 'Front desk' }} />
        <Stack.Screen name="board/[slug]" options={{ headerShown: false }} />
      </Stack>
    </>
  );
}

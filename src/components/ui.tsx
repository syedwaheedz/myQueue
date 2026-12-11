import React from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View, type TextInputProps, type ViewStyle } from 'react-native';
import { LED, usePalette } from '../lib/theme';

export function Screen({ children, style }: { children?: React.ReactNode; style?: ViewStyle }) {
  const p = usePalette();
  return <View style={[{ flex: 1, backgroundColor: p.bg }, style]}>{children}</View>;
}

export function H1({ children }: { children: React.ReactNode }) {
  const p = usePalette();
  return <Text style={{ fontSize: 28, fontWeight: '800', color: p.ink }} accessibilityRole="header">{children}</Text>;
}

export function Muted({ children, style }: { children: React.ReactNode; style?: object }) {
  const p = usePalette();
  return <Text style={[{ color: p.mute, fontSize: 15 }, style]}>{children}</Text>;
}

export function Card({ children, style }: { children: React.ReactNode; style?: ViewStyle }) {
  const p = usePalette();
  return <View style={[{ backgroundColor: p.panel, borderRadius: 16, padding: 16, gap: 10 }, style]}>{children}</View>;
}

export function Button({ label, onPress, kind = 'plain', big, disabled, busy }: {
  label: string; onPress: () => void; kind?: 'plain' | 'primary' | 'danger'; big?: boolean; disabled?: boolean; busy?: boolean;
}) {
  const p = usePalette();
  const bg = kind === 'primary' ? p.act : kind === 'danger' ? '#b3261e' : p.panel;
  const fg = kind === 'plain' ? p.ink : kind === 'primary' ? p.actInk : '#fff';
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ disabled: !!disabled || !!busy }} disabled={disabled || busy} onPress={onPress}
      style={({ pressed }) => [s.btn, { backgroundColor: bg, borderColor: p.line, opacity: disabled ? 0.45 : pressed ? 0.8 : 1, minHeight: big ? 84 : 50 }]}>
      {busy ? <ActivityIndicator color={fg} /> : <Text style={{ color: fg, fontSize: big ? 26 : 16, fontWeight: '700' }}>{label}</Text>}
    </Pressable>
  );
}

export function Field({ label, ...rest }: TextInputProps & { label: string }) {
  const p = usePalette();
  return (
    <View style={{ gap: 4, flexGrow: 1, flexBasis: 140 }}>
      <Text style={{ color: p.mute, fontSize: 14 }}>{label}</Text>
      <TextInput placeholderTextColor={p.mute} {...rest}
        style={[{ minHeight: 50, borderWidth: 1, borderColor: p.line, borderRadius: 12, paddingHorizontal: 14, fontSize: 16, color: p.ink, backgroundColor: p.bg }, rest.style]} />
    </View>
  );
}

/** Bilingual label: English with Telugu beneath. */
export function Bi({ en, te, color, size = 15 }: { en: string; te: string; color?: string; size?: number }) {
  const p = usePalette();
  return (
    <View>
      <Text style={{ color: color ?? p.ink, fontSize: size, fontWeight: '600' }}>{en}</Text>
      <Text style={{ color: color ?? p.mute, fontSize: size - 1, opacity: 0.8 }}>{te}</Text>
    </View>
  );
}

/** The red LED-style "now serving" panel. */
export function LedPanel({ number, size = 120, label = true }: { number: number; size?: number; label?: boolean }) {
  return (
    <View style={s.led} accessible accessibilityLabel={`Now serving token ${number || 'none'}`}>
      {label && <Text style={{ color: LED.label, fontWeight: '600', fontSize: 15 }}>Now serving · ప్రస్తుత టోకెన్</Text>}
      <Text style={{ color: LED.red, fontSize: size, lineHeight: size * 1.05, fontWeight: '800', fontVariant: ['tabular-nums'], textShadowColor: 'rgba(255,42,26,0.6)', textShadowRadius: 18 }}>
        {number || '–'}
      </Text>
    </View>
  );
}

export function Notice({ text }: { text: string }) {
  const p = usePalette();
  return <View style={{ backgroundColor: p.warnBg, borderRadius: 12, padding: 12 }}><Text style={{ color: p.warn, fontWeight: '700' }}>{text}</Text></View>;
}

const s = StyleSheet.create({
  btn: { borderRadius: 12, borderWidth: 1, paddingHorizontal: 18, alignItems: 'center', justifyContent: 'center', flexGrow: 1 },
  led: { backgroundColor: LED.bg, borderRadius: 18, paddingVertical: 16, paddingHorizontal: 20, alignItems: 'center' },
});

import React from 'react';
import { ActivityIndicator, Image, Platform, Pressable, StyleSheet, Text, TextInput, View, useWindowDimensions, type TextInputProps, type ViewStyle } from 'react-native';
import Svg, { Defs, RadialGradient, Rect, Stop } from 'react-native-svg';
import { LED, WIDE, font, space, usePalette, type Palette } from '../lib/theme';

/** Soft coloured light behind the content, so the glass layers on top have something to catch. */
export function Ambient({ a, b, strength, id = 'mq' }: { a?: string; b?: string; strength?: number; id?: string }) {
  const p = usePalette();
  const k = strength ?? p.glowStrength;
  // Gradient ids must be unique on the web page, where several screens can be mounted at once
  const gid = id + React.useId().replace(/[^a-zA-Z0-9]/g, '');
  return (
    <View style={[StyleSheet.absoluteFill, { pointerEvents: 'none' }]}>
      <Svg width="100%" height="100%" viewBox="0 0 100 100" preserveAspectRatio="none">
        <Defs>
          <RadialGradient id={`${gid}A`} cx="18" cy="8" r="55" gradientUnits="userSpaceOnUse">
            <Stop offset="0" stopColor={a ?? p.glowA} stopOpacity={k} />
            <Stop offset="1" stopColor={a ?? p.glowA} stopOpacity={0} />
          </RadialGradient>
          <RadialGradient id={`${gid}B`} cx="92" cy="22" r="45" gradientUnits="userSpaceOnUse">
            <Stop offset="0" stopColor={b ?? p.glowB} stopOpacity={k * 0.7} />
            <Stop offset="1" stopColor={b ?? p.glowB} stopOpacity={0} />
          </RadialGradient>
          <RadialGradient id={`${gid}C`} cx="60" cy="105" r="50" gradientUnits="userSpaceOnUse">
            <Stop offset="0" stopColor={a ?? p.glowA} stopOpacity={k * 0.5} />
            <Stop offset="1" stopColor={a ?? p.glowA} stopOpacity={0} />
          </RadialGradient>
        </Defs>
        <Rect x="0" y="0" width="100" height="100" fill={`url(#${gid}A)`} />
        <Rect x="0" y="0" width="100" height="100" fill={`url(#${gid}B)`} />
        <Rect x="0" y="0" width="100" height="100" fill={`url(#${gid}C)`} />
      </Svg>
    </View>
  );
}

// The browser blurs what is behind a glass layer. Phones get the same layers without the blur.
const webBlur = (Platform.OS === 'web' ? { backdropFilter: 'blur(20px) saturate(160%)', WebkitBackdropFilter: 'blur(20px) saturate(160%)' } : {}) as unknown as ViewStyle;

/** A frosted, see-through layer with a thin light edge. */
export function glass(p: Palette): ViewStyle {
  return { backgroundColor: p.glass, borderWidth: StyleSheet.hairlineWidth * 2, borderColor: p.glassEdge, boxShadow: p.glassShadow, ...webBlur };
}

export function Screen({ children, style }: { children?: React.ReactNode; style?: ViewStyle }) {
  const p = usePalette();
  return (
    <View style={{ flex: 1, backgroundColor: p.bg }}>
      <Ambient />
      <View style={[{ flex: 1 }, style]}>{children}</View>
    </View>
  );
}

/** True on tablets, desktops and TVs: rearrange into columns instead of shrinking. */
export function useWide() {
  return useWindowDimensions().width >= WIDE;
}

/** Puts the hero next to the details on wide screens and above them on phones. */
export function Split({ hero, children }: { hero: React.ReactNode; children: React.ReactNode }) {
  const wide = useWide();
  if (!wide) return <View style={{ gap: space.m }}>{hero}{children}</View>;
  return (
    <View style={{ flexDirection: 'row', gap: space.l, alignItems: 'flex-start' }}>
      <View style={{ flex: 5, gap: space.m }}>{hero}</View>
      <View style={{ flex: 6, gap: space.m }}>{children}</View>
    </View>
  );
}

export function H1({ children }: { children: React.ReactNode }) {
  const p = usePalette();
  return <Text style={{ fontSize: font.title, lineHeight: 30, fontWeight: '800', color: p.ink }} accessibilityRole="header">{children}</Text>;
}

export function Muted({ children, style }: { children: React.ReactNode; style?: object }) {
  const p = usePalette();
  return <Text style={[{ color: p.mute, fontSize: font.body, lineHeight: 22 }, style]}>{children}</Text>;
}

export function Card({ children, style }: { children: React.ReactNode; style?: ViewStyle }) {
  const p = usePalette();
  return <View style={[glass(p), { borderRadius: space.l, padding: space.m, gap: space.s }, style]}>{children}</View>;
}

export function Button({ label, onPress, kind = 'plain', big, disabled, busy }: {
  label: string; onPress: () => void; kind?: 'plain' | 'primary' | 'danger'; big?: boolean; disabled?: boolean; busy?: boolean;
}) {
  const p = usePalette();
  const bg = kind === 'primary' ? p.act : kind === 'danger' ? '#b3261e' : undefined;
  const fg = kind === 'plain' ? p.ink : kind === 'primary' ? p.actInk : '#fff';
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ disabled: !!disabled || !!busy }} disabled={disabled || busy} onPress={onPress}
      style={({ pressed }) => [s.btn, bg ? { backgroundColor: bg, borderColor: bg } : glass(p), { opacity: disabled ? 0.45 : pressed ? 0.8 : 1, minHeight: big ? 80 : 48 }]}>
      {busy ? <ActivityIndicator color={fg} /> : <Text style={{ color: fg, fontSize: big ? font.title : font.body, fontWeight: '700', textAlign: 'center' }}>{label}</Text>}
    </Pressable>
  );
}

export function Field({ label, ...rest }: TextInputProps & { label: string }) {
  const p = usePalette();
  return (
    <View style={{ gap: space.xs, flexGrow: 1, flexBasis: 144 }}>
      <Text style={{ color: p.mute, fontSize: font.small }}>{label}</Text>
      <TextInput placeholderTextColor={p.mute} {...rest}
        style={[glass(p), { minHeight: 48, borderRadius: space.m, paddingHorizontal: space.m, fontSize: font.body, color: p.ink }, rest.style]} />
    </View>
  );
}

/** Snaps any size to the four in the type scale. */
const snap = (n: number) => n >= 36 ? font.hero : n >= 20 ? font.title : n >= 15 ? font.body : font.small;

/** Bilingual label: English with Telugu beneath, same size, quieter. */
export function Bi({ en, te, color, size = font.body }: { en: string; te: string; color?: string; size?: number }) {
  const p = usePalette();
  const z = snap(size);
  return (
    <View>
      <Text style={{ color: color ?? p.ink, fontSize: z, fontWeight: '600' }}>{en}</Text>
      <Text style={{ color: color ?? p.mute, fontSize: z === font.title ? font.body : z, opacity: 0.8 }}>{te}</Text>
    </View>
  );
}

/** The "now serving" hero: a dark glass panel with the red LED number lit from behind. */
export function LedPanel({ number, size = 120, label = true }: { number: number; size?: number; label?: boolean }) {
  return (
    <View style={s.led} accessible accessibilityLabel={`Now serving token ${number || 'none'}`}>
      <Ambient a={LED.red} b={LED.red} strength={0.35} id="led" />
      {label && <Text style={{ color: LED.label, fontWeight: '600', fontSize: font.small, letterSpacing: 0.5 }}>Now serving · ప్రస్తుత టోకెన్</Text>}
      <Text style={{ color: LED.red, fontSize: size, lineHeight: size * 1.05, fontWeight: '800', fontVariant: ['tabular-nums'], textShadowColor: 'rgba(255,42,26,0.6)', textShadowRadius: 18 }}>
        {number || '–'}
      </Text>
    </View>
  );
}

/**
 * Shows the line itself instead of a number: one dot per person ahead, you at the end,
 * the door at the front. Up to 12 dots, then "+N".
 */
export function QueueLine({ ahead, label }: { ahead: number; label?: string }) {
  const p = usePalette();
  const shown = Math.min(ahead, 12);
  const more = ahead - shown;
  return (
    <View style={{ gap: space.s }} accessible accessibilityLabel={label ?? `${ahead} people ahead of you`}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs, flexWrap: 'wrap' }}>
        <View style={{ width: 8, height: 24, borderRadius: 4, backgroundColor: LED.red }} />
        {Array.from({ length: shown }, (_, i) => (
          <View key={i} style={{ width: 16, height: 16, borderRadius: 8, backgroundColor: p.mute, opacity: 0.35 + 0.5 * (1 - i / Math.max(shown, 1)) }} />
        ))}
        {more > 0 && <Text style={{ color: p.mute, fontSize: font.small, fontWeight: '700' }}>+{more}</Text>}
        <View style={{ width: 24, height: 24, borderRadius: 12, backgroundColor: p.act, borderWidth: 4, borderColor: p.glassEdge }} />
      </View>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
        <Text style={{ color: p.mute, fontSize: font.small }}>Door</Text>
        <Text style={{ color: p.act, fontSize: font.small, fontWeight: '700' }}>You</Text>
      </View>
    </View>
  );
}

export function Notice({ text }: { text: string }) {
  const p = usePalette();
  return <View style={{ backgroundColor: p.warnBg, borderRadius: space.m, padding: space.m }}><Text style={{ color: p.warn, fontWeight: '700' }}>{text}</Text></View>;
}

const s = StyleSheet.create({
  btn: { borderRadius: space.m, borderWidth: 1, paddingHorizontal: space.m, alignItems: 'center', justifyContent: 'center', flexGrow: 1 },
  led: { backgroundColor: LED.bg, borderRadius: space.l, paddingVertical: space.m, paddingHorizontal: space.l, alignItems: 'center', overflow: 'hidden', borderWidth: 1, borderColor: 'rgba(255,255,255,0.08)' },
});

/** Logo, name and address of a place. */
export function PlaceHeader({ name, address, logoUrl, sub, center }: { name: string; address?: string | null; logoUrl?: string | null; sub?: string; center?: boolean }) {
  const p = usePalette();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.m, justifyContent: center ? 'center' : 'flex-start' }}>
      {logoUrl ? <Image source={{ uri: logoUrl }} style={{ width: 56, height: 56, borderRadius: space.m, backgroundColor: '#fff' }} resizeMode="contain" accessibilityIgnoresInvertColors accessibilityLabel={`${name} logo`} /> : null}
      <View style={{ flexShrink: 1 }}>
        <Text style={{ fontSize: font.title, fontWeight: '800', color: p.ink }} accessibilityRole="header">{name}</Text>
        {sub ? <Text style={{ fontSize: font.body, fontWeight: '700', color: p.act }}>{sub}</Text> : null}
        {address ? <Text style={{ color: p.mute, fontSize: font.small }}>{address}</Text> : null}
      </View>
    </View>
  );
}

/** Shown above live data when a refresh failed, so the last known numbers stay visible. */
export function StaleNotice({ error }: { error: string | null }) {
  if (!error) return null;
  return <Notice text={`Can't reach the service right now. Showing the last numbers. ${error}`} />;
}

/** A small outlined button for lists. */
export function SmallButton({ label, onPress, disabled }: { label: string; onPress: () => void; disabled?: boolean }) {
  const p = usePalette();
  return (
    <Pressable accessibilityRole="button" disabled={disabled} onPress={onPress}
      style={({ pressed }) => [glass(p), { minHeight: 48, paddingHorizontal: space.m, borderRadius: space.m, justifyContent: 'center', opacity: disabled ? 0.4 : pressed ? 0.7 : 1 }]}>
      <Text style={{ color: p.ink, fontWeight: '600' }}>{label}</Text>
    </Pressable>
  );
}

export function SectionTitle({ children }: { children: React.ReactNode }) {
  const p = usePalette();
  return <Text style={{ fontSize: font.small, fontWeight: '700', color: p.mute, letterSpacing: 0.8, textTransform: 'uppercase' }} accessibilityRole="header">{children}</Text>;
}

/** Centers content and caps its width on tablets and the web. */
export const page = { padding: space.m, gap: space.m, maxWidth: 720, width: '100%' as const, alignSelf: 'center' as const };

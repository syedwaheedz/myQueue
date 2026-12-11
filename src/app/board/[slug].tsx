import React from 'react';
import { Pressable, Text, View, useWindowDimensions } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useKeepAwake } from 'expo-keep-awake';
import { QrCode } from '../../components/QrCode';
import { useQueue } from '../../lib/useQueue';
import { summarise } from '../../lib/queue';
import { patientLink } from '../../lib/config';
import { LED } from '../../lib/theme';
import { T } from '../../lib/i18n';

/** Waiting-room display for a TV, tablet or old phone. Keeps the screen on. */
export default function Board() {
  useKeepAwake();
  const { slug } = useLocalSearchParams<{ slug: string }>();
  const { clinic, queue, error } = useQueue(slug, false);
  const { width, height } = useWindowDimensions();
  const big = Math.min(width * 0.45, height * 0.5);
  if (error || !clinic || !queue) {
    return <View style={{ flex: 1, backgroundColor: LED.bg, justifyContent: 'center', alignItems: 'center' }}><Text style={{ color: LED.label, fontSize: 20 }}>{error ?? 'Loading…'}</Text></View>;
  }
  const m = summarise(queue, clinic);
  return (
    <View style={{ flex: 1, backgroundColor: LED.bg, padding: 24, justifyContent: 'space-between' }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <Pressable onLongPress={() => router.back()} accessibilityHint="Long press to leave the board">
          <Text style={{ color: '#fff', fontSize: Math.max(24, width * 0.035), fontWeight: '800' }}>{clinic.name}</Text>
        </Pressable>
        <Text style={{ color: LED.label, fontSize: Math.max(16, width * 0.02) }}>{clinic.doctor ?? ''}</Text>
      </View>
      <View style={{ alignItems: 'center' }}>
        <Text style={{ color: LED.label, fontSize: Math.max(20, width * 0.028), fontWeight: '600' }}>{T.nowServing.en} · {T.nowServing.te}</Text>
        <Text style={{ color: LED.red, fontSize: big, lineHeight: big * 1.05, fontWeight: '800', fontVariant: ['tabular-nums'], textShadowColor: 'rgba(255,42,26,0.6)', textShadowRadius: 24 }}>{m.current || '–'}</Text>
        {queue.paused ? (
          <Text style={{ color: '#ffb347', fontSize: Math.max(20, width * 0.03), fontWeight: '700' }}>{T.paused.en}{queue.notice ? `: ${queue.notice}` : ''}</Text>
        ) : (
          <View style={{ flexDirection: 'row', gap: 16, flexWrap: 'wrap', justifyContent: 'center' }}>
            {m.waiting.slice(0, 4).map(t => (
              <Text key={t.number} style={{ color: LED.soft, backgroundColor: '#1d2124', borderRadius: 14, paddingHorizontal: 18, fontSize: Math.max(36, width * 0.06), fontWeight: '800' }}>{t.number}</Text>
            ))}
          </View>
        )}
      </View>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-end', gap: 16 }}>
        <View style={{ flexShrink: 1 }}>
          <Text style={{ color: LED.label, fontSize: Math.max(14, width * 0.016) }}>{T.scan.en}</Text>
          <Text style={{ color: LED.label, fontSize: Math.max(14, width * 0.016), opacity: 0.8 }}>{T.scan.te}</Text>
        </View>
        <QrCode value={patientLink(clinic.slug)} size={Math.max(110, Math.min(180, width * 0.12))} />
      </View>
    </View>
  );
}

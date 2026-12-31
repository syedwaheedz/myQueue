import React, { useEffect, useState } from 'react';
import { Image, Pressable, Text, View, useWindowDimensions } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useKeepAwake } from 'expo-keep-awake';
import { QrCode } from '../../components/QrCode';
import { Ambient } from '../../components/ui';
import { usePlace, useQueueState } from '../../lib/useQueue';
import { formatDay, indiaToday, summarise, type Queue } from '../../lib/queue';
import { joinLink, placeDayLink, placeLink } from '../../lib/config';
import { backend, type DayCode } from '../../lib/backend';
import { LED } from '../../lib/theme';
import { T } from '../../lib/i18n';

function Tile({ queue, size, showName }: { queue: Queue; size: number; showName: boolean }) {
  const { state } = useQueueState(queue, false);
  const m = state ? summarise(state, queue) : null;
  return (
    <View style={{ flex: 1, minWidth: 264, backgroundColor: 'rgba(255,255,255,0.05)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.10)', borderRadius: 24, padding: 16, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }}>
      <Ambient a={LED.red} b={LED.red} strength={0.22} id="tile" />
      {showName && <Text style={{ color: '#fff', fontSize: Math.max(22, size * 0.16), fontWeight: '800', textAlign: 'center' }} numberOfLines={1}>{queue.name}</Text>}
      <Text style={{ color: LED.label, fontSize: Math.max(16, size * 0.1) }}>{T.nowServing.en} · {T.nowServing.te}</Text>
      <Text style={{ color: LED.red, fontSize: size, lineHeight: size * 1.05, fontWeight: '800', fontVariant: ['tabular-nums'], textShadowColor: 'rgba(255,42,26,0.6)', textShadowRadius: 24 }}>{m?.current || '–'}</Text>
      {state?.paused ? (
        <Text style={{ color: '#ffb347', fontSize: Math.max(18, size * 0.12), fontWeight: '700', textAlign: 'center' }}>{T.paused.en}{state.notice ? `: ${state.notice}` : ''}</Text>
      ) : (
        <View style={{ flexDirection: 'row', gap: 16, flexWrap: 'wrap', justifyContent: 'center' }}>
          {(m?.waiting ?? []).slice(0, 4).map(t => (
            <Text key={t.number} style={{ color: LED.soft, backgroundColor: 'rgba(255,255,255,0.07)', borderRadius: 16, paddingHorizontal: 16, fontSize: Math.max(28, size * 0.22), fontWeight: '800' }}>{t.number}</Text>
          ))}
        </View>
      )}
    </View>
  );
}

/** Today's join code for the board, read with the board key and fetched again after midnight. */
function useBoardCode(slug: string | undefined, key: string | undefined) {
  const [code, setCode] = useState<DayCode | null>(null);
  useEffect(() => {
    if (!slug || !key) return;
    let alive = true;
    const load = () => backend.boardCode(slug, key).then(c => { if (alive) setCode(c); }).catch(() => { /* keep the last code; retried below */ });
    load();
    // Every 5 minutes, so a new day (or a new code made at the desk) shows soon after
    const timer = setInterval(load, 5 * 60_000);
    return () => { alive = false; clearInterval(timer); };
  }, [slug, key]);
  return code && code.day === indiaToday() ? code : null;
}

/** Waiting-room display for a TV, tablet or old phone. Shows every open queue. Keeps the screen on. */
export default function Board() {
  useKeepAwake();
  const { slug, q, b } = useLocalSearchParams<{ slug: string; q?: string; b?: string }>();
  const { place, queues, error } = usePlace(slug);
  const { width, height } = useWindowDimensions();
  const today = useBoardCode(slug, b);
  if (error || !place) {
    return <View style={{ flex: 1, backgroundColor: LED.bg, justifyContent: 'center', alignItems: 'center' }}><Text style={{ color: LED.label, fontSize: 20 }}>{error ?? 'Loading…'}</Text></View>;
  }
  const wanted = q ? q.split(',') : null;
  const shown = queues.filter(x => x.active && (!wanted || wanted.includes(x.code))).slice(0, 6);
  const cols = shown.length <= 1 ? 1 : width > height ? Math.min(3, shown.length) : 1;
  const rows = Math.ceil(shown.length / cols) || 1;
  const size = Math.min((width / cols) * 0.42, (height / rows) * 0.42);
  const joinable = shown.filter(x => x.selfJoin);
  const daily = joinable.some(x => x.dailyQr);
  // A daily QR needs today's code; without the board key the board shows how to fix that instead
  const qrValue = daily && !today ? null
    : joinable.length === 1 ? joinLink(place.slug, joinable[0].code, joinable[0].dailyQr ? today?.code : null)
    : daily ? placeDayLink(place.slug, today?.code) : placeLink(place.slug);
  const qrSize = Math.max(110, Math.min(200, width * 0.13));
  return (
    <View style={{ flex: 1, backgroundColor: LED.bg, padding: 24, gap: 16 }}>
      <Ambient a="#1d8f97" b="#b4532a" strength={0.3} id="board" />
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 16 }}>
        {place.logoUrl ? <Image source={{ uri: place.logoUrl }} style={{ width: 48, height: 48, borderRadius: 10, backgroundColor: '#fff' }} resizeMode="contain" /> : null}
        <Pressable onLongPress={() => router.back()} accessibilityHint="Long press to leave the board" style={{ flex: 1 }}>
          <Text style={{ color: '#fff', fontSize: Math.max(24, width * 0.03), fontWeight: '800' }} numberOfLines={1}>{place.name}</Text>
        </Pressable>
      </View>
      <View style={{ flex: 1, flexDirection: 'row', flexWrap: 'wrap', gap: 16 }}>
        {shown.map(x => <Tile key={x.id} queue={x} size={size} showName={shown.length > 1 || x.name !== 'General'} />)}
      </View>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-end', gap: 16 }}>
        <View style={{ flexShrink: 1 }}>
          <Text style={{ color: LED.label, fontSize: Math.max(16, width * 0.018), fontWeight: '700' }}>{T.scanJoin.en}</Text>
          <Text style={{ color: LED.label, fontSize: Math.max(14, width * 0.016), opacity: 0.8 }}>{T.scanJoin.te}</Text>
          {daily && today ? <Text style={{ color: '#ffb347', fontSize: Math.max(14, width * 0.015), marginTop: 6 }}>{T.todayOnly.en} · {T.todayOnly.te} · {formatDay(today.day)}</Text> : null}
          {daily && !today ? <Text style={{ color: '#ffb347', fontSize: Math.max(14, width * 0.015), marginTop: 6 }}>To show today's QR here, open the display board from the desk screen of the myQueue app.</Text> : null}
        </View>
        {qrValue ? <QrCode value={qrValue} size={qrSize} /> : null}
      </View>
    </View>
  );
}

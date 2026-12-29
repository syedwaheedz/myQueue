import React from 'react';
import { Linking, ScrollView, Text, View } from 'react-native';
import { Stack, router, useLocalSearchParams } from 'expo-router';
import { Bi, Button, Card, Muted, Notice, PlaceHeader, Screen, page } from '../../components/ui';
import { usePlace, useQueueState } from '../../lib/useQueue';
import { summarise, type Place, type Queue } from '../../lib/queue';
import { T } from '../../lib/i18n';
import { whatsappBookLink } from '../../lib/config';
import { LED, usePalette } from '../../lib/theme';

function QueueCard({ place, queue, day }: { place: Place; queue: Queue; day?: string }) {
  const p = usePalette();
  const { state } = useQueueState(queue, false);
  const m = state ? summarise(state, queue) : null;
  return (
    <Card>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <View style={{ flex: 1 }}>
          <Text style={{ fontSize: 20, fontWeight: '800', color: p.ink }}>{queue.name}</Text>
          <Muted>{m ? `${m.waiting.length} waiting · ${T.waiting.te} ${m.waiting.length}` : 'Loading…'}</Muted>
          {state?.paused && <Text style={{ color: p.warn, fontWeight: '700' }}>{T.paused.en}{state.notice ? `: ${state.notice}` : ''}</Text>}
        </View>
        <View style={{ backgroundColor: LED.bg, borderRadius: 12, paddingVertical: 6, paddingHorizontal: 14, alignItems: 'center', minWidth: 84 }}>
          <Text style={{ color: LED.label, fontSize: 11 }}>{T.nowServing.en}</Text>
          <Text style={{ color: LED.red, fontSize: 36, fontWeight: '800', fontVariant: ['tabular-nums'] }}>{m?.current || '–'}</Text>
        </View>
      </View>
      <View style={{ flexDirection: 'row', gap: 10 }}>
        {queue.selfJoin && (!queue.dailyQr || day) && <Button kind="primary" label={T.join.en} onPress={() => router.push({ pathname: '/j/[slug]/[code]', params: day ? { slug: place.slug, code: queue.code, k: day } : { slug: place.slug, code: queue.code } })} />}
        <Button label="I have a token" onPress={() => router.push({ pathname: '/q/[slug]/[code]', params: { slug: place.slug, code: queue.code } })} />
      </View>
      {queue.selfJoin && queue.dailyQr && !day && <Muted style={{ fontSize: 13 }}>{T.scanToday.en} · {T.scanToday.te}</Muted>}
    </Card>
  );
}

export default function PlacePage() {
  const { slug, k } = useLocalSearchParams<{ slug: string; k?: string }>();
  const { place, queues, error } = usePlace(slug);
  if (error) return <Screen style={{ padding: 20 }}><Notice text={error} /></Screen>;
  if (!place) return <Screen style={{ padding: 20 }}><Muted>Loading…</Muted></Screen>;
  const open = queues.filter(q => q.active);
  return (
    <Screen>
      <Stack.Screen options={{ title: place.name }} />
      <ScrollView contentContainerStyle={[page, { maxWidth: 560 }]}>
        <PlaceHeader name={place.name} address={place.address} logoUrl={place.logoUrl} />
        <Bi en="Pick your queue" te="మీ క్యూను ఎంచుకోండి" size={16} />
        {open.length ? open.map(q => <QueueCard key={q.id} place={place} queue={q} day={k} />) : <Notice text="No queue is open here right now." />}
        {open.some(q => q.remoteBooking) && whatsappBookLink(place.slug) ? <Button label={`${T.bookWa.en} · ${T.bookWa.te}`} onPress={() => Linking.openURL(whatsappBookLink(place.slug))} /> : null}
        <Muted>{T.wait.en}</Muted>
      </ScrollView>
    </Screen>
  );
}

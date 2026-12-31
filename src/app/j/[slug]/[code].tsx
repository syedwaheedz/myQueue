import React, { useEffect, useState } from 'react';
import { Linking, ScrollView, Text, View } from 'react-native';
import { Stack, router, useLocalSearchParams } from 'expo-router';
import { Bi, Button, Card, Field, LedPanel, Muted, Notice, PlaceHeader, Screen, page } from '../../../components/ui';
import { usePlace, useQueueState } from '../../../lib/useQueue';
import { NO_CODE, joinProblem, summarise } from '../../../lib/queue';
import { whatsappBookLink } from '../../../lib/config';
import { backend } from '../../../lib/backend';
import { deviceId, findMyToken, rememberToken } from '../../../lib/mine';
import { openToken } from '../../../lib/nav';
import { getJSON, setJSON } from '../../../lib/storage';
import { T } from '../../../lib/i18n';
import { usePalette } from '../../../lib/theme';

const LAST_NAME = 'myqueue-last-name';

export default function JoinScreen() {
  const p = usePalette();
  const { slug, code, k } = useLocalSearchParams<{ slug: string; code: string; k?: string }>();
  const { place, queues, error } = usePlace(slug);
  const queue = queues.find(q => q.code === code && q.active) ?? null;
  const { state } = useQueueState(queue, false);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  // Remember the name for next time, and send people who already joined straight to their token
  useEffect(() => { getJSON<string>(LAST_NAME).then(n => n && setName(n)); }, []);
  useEffect(() => {
    if (!slug || !code) return;
    findMyToken(slug, code).then(t => { if (t?.key) openToken(slug, code, t.number, true); });
  }, [slug, code]);

  if (error) return <Screen style={{ padding: 24 }}><Notice text={error} /></Screen>;
  if (!place) return <Screen style={{ padding: 24 }}><Muted>Loading…</Muted></Screen>;
  if (!queue) return <Screen style={{ padding: 24, gap: 16 }}><Notice text="This queue is not open right now." /><Button label="See this place" onPress={() => router.replace({ pathname: '/p/[slug]', params: { slug: place.slug } })} /></Screen>;

  const m = state ? summarise(state, queue) : null;
  // Problems that don't depend on the name. An old or shared link has no code for today.
  const blocked = state ? joinProblem(queue, state, 'ok', queue.dailyQr ? (k ?? '') : undefined) : null;
  const waLink = queue.remoteBooking ? whatsappBookLink(place.slug) : '';

  const join = async () => {
    const issue = state ? joinProblem(queue, state, name) : null;
    if (issue) { setProblem(issue); return; }
    setBusy(true); setProblem(null);
    try {
      const r = await backend.join(queue, name.trim(), phone, await deviceId(), k ?? null);
      await setJSON(LAST_NAME, name.trim());
      await rememberToken({ slug: place.slug, code: queue.code, number: r.number, day: state?.day ?? '', placeName: place.name, queueName: queue.name, key: r.key });
      openToken(place.slug, queue.code, r.number, true);
    } catch (e) {
      setProblem(e instanceof Error ? e.message : 'Could not join. Please try again.');
      setBusy(false);
    }
  };

  return (
    <Screen>
      <Stack.Screen options={{ title: place.name }} />
      <ScrollView contentContainerStyle={[page, { maxWidth: 520, padding: 24 }]} keyboardShouldPersistTaps="handled">
        <PlaceHeader name={place.name} address={place.address} logoUrl={place.logoUrl} sub={queue.name !== 'General' ? queue.name : undefined} />
        <LedPanel number={m?.current ?? 0} size={80} />
        {m && <Muted>{m.waiting.length} waiting now · {T.minutes.en(Math.round(m.waiting.length * m.avgMinutes))} for a new token</Muted>}
        {blocked ? (
          <>
            <Notice text={blocked === 'Please ask at the desk for a token' ? `${T.askDesk.en} ${T.askDesk.te}`
              : blocked === NO_CODE ? `${T.scanToday.en}. ${T.scanToday.te}. The code changes every day.` : blocked} />
            {waLink ? <Button kind="primary" label={T.bookWa.en} onPress={() => Linking.openURL(waLink)} /> : null}
          </>
        ) : (
          <Card>
            <Bi en={T.join.en} te={T.join.te} size={18} />
            <Field label={`${T.yourName.en} · ${T.yourName.te}`} value={name} onChangeText={setName} maxLength={60} autoComplete="name" textContentType="name" />
            <Field label={`${T.phoneOptional.en} · ${T.phoneOptional.te}`} value={phone} onChangeText={v => setPhone(v.replace(/[^0-9+ ]/g, ''))} keyboardType="phone-pad" maxLength={16} autoComplete="tel" />
            {problem && <Text style={{ color: p.warn, fontWeight: '600' }} accessibilityLiveRegion="polite">{problem}</Text>}
            <Button kind="primary" big label="Get my token" busy={busy} disabled={name.trim().length < 2} onPress={join} />
            <Muted style={{ fontSize: 13 }}>Your name is shown only to the staff here. It is cleared at the end of the day.</Muted>
          </Card>
        )}
        <View style={{ height: 8 }} />
        <Button label="I already have a token" onPress={() => router.push({ pathname: '/q/[slug]/[code]', params: { slug: place.slug, code: queue.code } })} />
      </ScrollView>
    </Screen>
  );
}

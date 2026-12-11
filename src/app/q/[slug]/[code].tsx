import React, { useEffect, useState } from 'react';
import { ScrollView, Share, Text, View } from 'react-native';
import { Stack, router, useLocalSearchParams } from 'expo-router';
import { Bi, Button, Card, Field, LedPanel, Muted, Notice, PlaceHeader, Screen, StaleNotice, page } from '../../../components/ui';
import { usePlace, useQueueState } from '../../../lib/useQueue';
import { summariseFor, summarise, isNear } from '../../../lib/queue';
import { T } from '../../../lib/i18n';
import { LED, usePalette } from '../../../lib/theme';
import { backend } from '../../../lib/backend';
import { getPushTarget } from '../../../lib/push';
import { findMyToken, forgetToken, rememberToken, type MyToken } from '../../../lib/mine';
import { queueLink } from '../../../lib/config';
import { confirm } from '../../../lib/confirm';

export default function LiveToken() {
  const p = usePalette();
  const { slug, code, t } = useLocalSearchParams<{ slug: string; code: string; t?: string }>();
  const myNumber = Number(t) || 0;
  const { place, queues, error: placeError } = usePlace(slug);
  const queue = queues.find(q => q.code === code) ?? null;
  const { state, error, updatedAt } = useQueueState(queue, false);
  const [entry, setEntry] = useState('');
  const [alert, setAlert] = useState<{ busy?: boolean; msg?: string; on?: boolean }>({});
  const [mine, setMine] = useState<MyToken | undefined>();

  useEffect(() => {
    if (slug && code && myNumber) findMyToken(slug, code, myNumber).then(setMine);
  }, [slug, code, myNumber]);
  // Keep tokens typed in by hand on the home screen too
  useEffect(() => {
    if (place && queue && state && myNumber && !mine && state.tokens.some(x => x.number === myNumber)) {
      rememberToken({ slug: place.slug, code: queue.code, number: myNumber, day: state.day, placeName: place.name, queueName: queue.name });
    }
  }, [place, queue, state, myNumber, mine]);

  if (placeError) return <Screen style={{ padding: 20 }}><Notice text={placeError} /></Screen>;
  if (place && !queue) return <Screen style={{ padding: 20 }}><Notice text="This queue was not found." /></Screen>;
  if (!place || !queue || !state) return <Screen style={{ padding: 20 }}>{error ? <Notice text={error} /> : <Muted>Loading the queue…</Muted>}</Screen>;

  const m = myNumber ? summariseFor(state, queue, myNumber) : null;
  const base = m ?? summarise(state, queue);
  const msg = !m ? null : m.mine === 'serving' ? T.turn : m.mine === 'skipped' ? T.skipped : m.mine === 'done' ? T.done
    : m.mine === 'cancelled' ? T.cancelled : m.mine === 'unknown' ? T.unknown : isNear(m) ? T.near : T.wait;
  const urgent = !!m && isNear(m);
  const alertsPossible = backend.mode === 'live';

  const alertMe = async () => {
    setAlert({ busy: true });
    try {
      const r = await getPushTarget();
      if (!r.target) { setAlert({ msg: r.reason }); return; }
      const ok = await backend.subscribePush(queue, myNumber, r.target);
      setAlert(ok ? { on: true, msg: 'Alerts are on. We will alert you when 2 people are ahead of you, and again when it is your turn.' }
        : { msg: 'This token is not waiting today, so alerts were not set.' });
    } catch (e) { setAlert({ msg: e instanceof Error ? e.message : 'Could not set alerts.' }); }
  };

  const leave = async () => {
    if (!mine?.key) return;
    if (!(await confirm('Leave the queue?', `Token ${myNumber} will be given up. You can join again later with a new token.`, 'Leave'))) return;
    try {
      await backend.leave(mine.key);
      await forgetToken(place.slug, queue.code, myNumber);
      setMine(undefined);
    } catch (e) { setAlert({ msg: e instanceof Error ? e.message : 'Could not leave the queue.' }); }
  };

  return (
    <Screen>
      <Stack.Screen options={{ title: myNumber ? `Token ${myNumber}` : place.name }} />
      <ScrollView contentContainerStyle={[page, { maxWidth: 560, padding: 20 }]}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
          <PlaceHeader name={place.name} logoUrl={place.logoUrl} sub={queue.name !== 'General' ? queue.name : undefined} />
          <Muted style={{ fontSize: 13 }}>● Live{updatedAt ? ` ${new Date(updatedAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}` : ''}</Muted>
        </View>
        <StaleNotice error={error} />
        <LedPanel number={base.current} />
        {state.paused && <Notice text={`${T.paused.en}${state.notice ? ': ' + state.notice : ''} · ${T.paused.te}`} />}
        {m ? (
          <>
            <View style={{ flexDirection: 'row', gap: 12 }}>
              <Card style={{ flex: 1 }}><Bi en={T.yourToken.en} te={T.yourToken.te} size={14} /><Text style={{ fontSize: 44, fontWeight: '800', color: p.ink }}>{myNumber}</Text></Card>
              <Card style={{ flex: 1 }}><Bi en={T.ahead.en} te={T.ahead.te} size={14} /><Text style={{ fontSize: 44, fontWeight: '800', color: p.ink }}>{m.mine === 'waiting' ? m.ahead : '–'}</Text></Card>
            </View>
            {m.mine === 'waiting' && m.ahead > 0 && <Muted>{T.minutes.en(m.waitMinutes)}, going by today's pace · {T.minutes.te(m.waitMinutes)}</Muted>}
            {msg && (
              <View accessibilityLiveRegion="polite" style={{ borderRadius: 14, padding: 16, backgroundColor: urgent ? LED.red : p.panel }}>
                <Bi en={msg.en} te={msg.te} size={19} color={urgent ? '#fff' : undefined} />
              </View>
            )}
            {m.mine === 'waiting' && alertsPossible && !alert.on && (
              <Card>
                <Button kind="primary" label={T.alertMe.en} onPress={alertMe} busy={alert.busy} />
                <Muted style={{ fontSize: 13 }}>{T.alertMe.te}. Free, no app needed on Android.</Muted>
              </Card>
            )}
            {alert.msg && <Muted>{alert.msg}</Muted>}
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <Button label="Share" onPress={() => Share.share({ message: `My token at ${place.name}: ${myNumber}. Live status: ${queueLink(place.slug, queue.code, myNumber)}` })} />
              {mine?.key && m.mine === 'waiting' && <Button kind="danger" label={T.leave.en} onPress={leave} />}
            </View>
            <Button label="Use a different token number" onPress={() => router.setParams({ t: '' })} />
          </>
        ) : (
          <Card>
            <Field label={`${T.tokenNumber.en} · ${T.tokenNumber.te}`} value={entry} onChangeText={v => setEntry(v.replace(/\D/g, ''))} keyboardType="number-pad" maxLength={4} />
            <Button kind="primary" label="Track my token" disabled={!entry} onPress={() => router.setParams({ t: entry })} />
            <Muted>{base.waiting.length} people waiting now.</Muted>
            {queue.selfJoin && queue.active && <Button label={T.join.en} onPress={() => router.push({ pathname: '/j/[slug]/[code]', params: { slug: place.slug, code: queue.code } })} />}
          </Card>
        )}
      </ScrollView>
    </Screen>
  );
}

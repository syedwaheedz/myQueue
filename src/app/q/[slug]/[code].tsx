import React, { useEffect, useState } from 'react';
import { ScrollView, Share, Text, View } from 'react-native';
import { Stack, router, useLocalSearchParams } from 'expo-router';
import { Bi, Button, Card, Field, LedPanel, Muted, Notice, PlaceHeader, QueueLine, Screen, Split, StaleNotice, glass, page, useWide } from '../../../components/ui';
import { usePlace, useQueueState } from '../../../lib/useQueue';
import { summariseFor, summarise, isNear } from '../../../lib/queue';
import { T } from '../../../lib/i18n';
import { LED, font, space, usePalette } from '../../../lib/theme';
import { backend } from '../../../lib/backend';
import { getPushTarget } from '../../../lib/push';
import { findMyToken, forgetToken, rememberToken, type MyToken } from '../../../lib/mine';
import { queueLink } from '../../../lib/config';
import { confirm } from '../../../lib/confirm';

export default function LiveToken() {
  const p = usePalette();
  const wide = useWide();
  const { slug, code, t } = useLocalSearchParams<{ slug: string; code: string; t?: string }>();
  const myNumber = Number(t) || 0;
  const { place, queues, error: placeError } = usePlace(slug);
  const queue = queues.find(q => q.code === code) ?? null;
  const { state, error, updatedAt } = useQueueState(queue, false);
  const [entry, setEntry] = useState('');
  const [alert, setAlert] = useState<{ busy?: boolean; msg?: string; on?: boolean }>({});
  const [mine, setMine] = useState<MyToken | undefined>();
  const [answering, setAnswering] = useState(false);

  useEffect(() => {
    if (slug && code && myNumber) findMyToken(slug, code, myNumber).then(setMine);
  }, [slug, code, myNumber]);
  // Keep tokens typed in by hand on the home screen too
  useEffect(() => {
    if (place && queue && state && myNumber && !mine && state.tokens.some(x => x.number === myNumber)) {
      rememberToken({ slug: place.slug, code: queue.code, number: myNumber, day: state.day, placeName: place.name, queueName: queue.name });
    }
  }, [place, queue, state, myNumber, mine]);

  if (placeError) return <Screen style={{ padding: 24 }}><Notice text={placeError} /></Screen>;
  if (place && !queue) return <Screen style={{ padding: 24 }}><Notice text="This queue was not found." /></Screen>;
  if (!place || !queue || !state) return <Screen style={{ padding: 24 }}>{error ? <Notice text={error} /> : <Muted>Loading the queue…</Muted>}</Screen>;

  const m = myNumber ? summariseFor(state, queue, myNumber) : null;
  const base = m ?? summarise(state, queue);
  const msg = !m ? null : m.mine === 'serving' ? T.turn : m.mine === 'skipped' ? T.skipped : m.mine === 'done' ? T.done
    : m.mine === 'cancelled' ? T.cancelled : m.mine === 'lapsed' ? T.lapsed : m.mine === 'unknown' ? T.unknown : isNear(m) ? T.near : T.wait;
  const confirmState = m ? state.tokens.find(x => x.number === myNumber)?.confirm ?? null : null;
  const askNow = m?.mine === 'waiting' && (confirmState === 'asked' || confirmState === 'reminded');
  const answer = async (f: () => Promise<boolean>, failMsg: string) => {
    setAnswering(true);
    try { if (!(await f())) setAlert({ msg: failMsg }); } catch (e) { setAlert({ msg: e instanceof Error ? e.message : failMsg }); }
    setAnswering(false);
  };
  const urgent = !!m && isNear(m);
  const alertsPossible = backend.mode === 'live';

  const alertMe = async () => {
    setAlert({ busy: true });
    try {
      const r = await getPushTarget();
      if (!r.target) { setAlert({ msg: r.reason }); return; }
      const ok = await backend.subscribePush(queue, myNumber, r.target);
      setAlert(ok ? { on: true, msg: queue.confirmAhead > 0
          ? `Alerts are on. When ${queue.confirmAhead} people are ahead of you, we will ask you to confirm you are coming. If you don't answer that alert or the reminder ${queue.confirmMinutes} minutes later, your token is cancelled.`
          : 'Alerts are on. We will alert you when 2 people are ahead of you, and again when it is your turn.' }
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
      <ScrollView contentContainerStyle={[page, { maxWidth: wide ? 1040 : 560, padding: space.l }]}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
          <PlaceHeader name={place.name} logoUrl={place.logoUrl} sub={queue.name !== 'General' ? queue.name : undefined} />
          <Muted style={{ fontSize: 13 }}>● Live{updatedAt ? ` ${new Date(updatedAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}` : ''}</Muted>
        </View>
        <StaleNotice error={error} />
        <Split hero={
          <>
            <LedPanel number={base.current} size={wide ? 160 : 120} />
            {state.paused && <Notice text={`${T.paused.en}${state.notice ? ': ' + state.notice : ''} · ${T.paused.te}`} />}
          </>
        }>
        {m ? (
          <>
            {/* One group: your token, the line in front of you and the wait */}
            <Card style={{ gap: space.m }}>
              <View style={{ flexDirection: 'row', gap: space.m }}>
                <View style={{ flex: 1 }}><Bi en={T.yourToken.en} te={T.yourToken.te} size={font.small} /><Text style={{ fontSize: font.hero, fontWeight: '800', color: p.act, fontVariant: ['tabular-nums'] }}>{myNumber}</Text></View>
                <View style={{ flex: 1 }}><Bi en={T.ahead.en} te={T.ahead.te} size={font.small} /><Text style={{ fontSize: font.hero, fontWeight: '800', color: p.ink, fontVariant: ['tabular-nums'] }}>{m.mine === 'waiting' ? m.ahead : '–'}</Text></View>
              </View>
              {m.mine === 'waiting' && <QueueLine ahead={m.ahead} label={`${m.ahead} people ahead of you`} />}
              {m.mine === 'waiting' && m.ahead > 0 && <Muted>{T.minutes.en(m.waitMinutes)}, going by today's pace · {T.minutes.te(m.waitMinutes)}</Muted>}
            </Card>
            {msg && (
              <View accessibilityLiveRegion="polite" style={[urgent ? { backgroundColor: LED.red } : glass(p), { borderRadius: space.m, padding: space.m }]}>
                <Bi en={msg.en} te={msg.te} size={font.body} color={urgent ? '#fff' : undefined} />
              </View>
            )}
            {askNow && (
              <Card style={{ borderWidth: 2, borderColor: LED.red }}>
                <Bi en={T.confirmAsk.en} te={T.confirmAsk.te} size={font.body} />
                {confirmState === 'reminded' && <Text style={{ color: p.warn, fontWeight: '700' }}>Reminder: answer within {queue.confirmMinutes} minutes or this token is cancelled.</Text>}
                <Button kind="primary" big label={`${T.coming.en} · ${T.coming.te}`} busy={answering}
                  onPress={() => answer(() => backend.confirm(queue, myNumber), 'This token is no longer waiting.')} />
              </Card>
            )}
            {m.mine === 'waiting' && confirmState === 'confirmed' && <Muted>{T.confirmed.en} · {T.confirmed.te}</Muted>}
            {m.mine === 'lapsed' && (mine?.key ? (
              <Button kind="primary" big label={`${T.backOn.en} · ${T.backOn.te}`} busy={answering}
                onPress={() => answer(() => backend.reenable(mine.key!), 'Could not turn the token back on. Please ask at the desk.')} />
            ) : <Muted>Please ask at the desk to bring your token back.</Muted>)}
            {m.mine === 'lapsed' && mine?.key && <Muted>You will go in right after the person who is inside now.</Muted>}
            {m.mine === 'waiting' && alertsPossible && !alert.on && (
              <Card>
                <Button kind="primary" label={T.alertMe.en} onPress={alertMe} busy={alert.busy} />
                <Muted style={{ fontSize: 13 }}>{T.alertMe.te}. Free, no app needed on Android.</Muted>
              </Card>
            )}
            {alert.msg && <Muted>{alert.msg}</Muted>}
            <View style={{ flexDirection: 'row', gap: 8 }}>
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
        </Split>
      </ScrollView>
    </Screen>
  );
}

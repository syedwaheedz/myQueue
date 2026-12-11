import React, { useEffect, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { Stack, useLocalSearchParams, router } from 'expo-router';
import { Bi, Button, Card, Field, LedPanel, Muted, Notice, Screen } from '../../components/ui';
import { useQueue } from '../../lib/useQueue';
import { summariseFor, summarise, isNear } from '../../lib/queue';
import { T } from '../../lib/i18n';
import { LED, usePalette } from '../../lib/theme';
import { backend } from '../../lib/backend';
import { getPushToken } from '../../lib/push';
import { setJSON } from '../../lib/storage';

export default function PatientScreen() {
  const p = usePalette();
  const { slug, t } = useLocalSearchParams<{ slug: string; t?: string }>();
  const myNumber = Number(t) || 0;
  const { clinic, queue, error, updatedAt } = useQueue(slug, false);
  const [entry, setEntry] = useState('');
  const [alert, setAlert] = useState<{ busy?: boolean; msg?: string }>({});

  useEffect(() => {
    if (clinic && queue && myNumber) setJSON('recent-token', { slug: clinic.slug, token: myNumber, name: clinic.name, day: queue.day });
  }, [clinic, queue, myNumber]);

  if (error) return <Screen style={{ padding: 20 }}><Notice text={error} /></Screen>;
  if (!clinic || !queue) return <Screen style={{ padding: 20 }}><Muted>Loading the queue…</Muted></Screen>;

  const m = myNumber ? summariseFor(queue, clinic, myNumber) : null;
  const base = m ?? summarise(queue, clinic);
  const msg = !m ? null : m.mine === 'serving' ? T.turn : m.mine === 'skipped' ? T.skipped : m.mine === 'done' ? T.done : m.mine === 'unknown' ? T.unknown : isNear(m) ? T.near : T.wait;
  const urgent = !!m && isNear(m);

  const alertMe = async () => {
    setAlert({ busy: true });
    const r = await getPushToken();
    if (!r.token) { setAlert({ msg: r.reason }); return; }
    try {
      const ok = await backend.subscribePush(clinic, myNumber, r.token);
      setAlert({ msg: ok ? 'We will alert you when 2 patients are ahead of you and again when it is your turn.' : 'This token is not waiting today, so alerts were not set.' });
    } catch (e) { setAlert({ msg: e instanceof Error ? e.message : 'Could not set alerts.' }); }
  };

  return (
    <Screen>
      <Stack.Screen options={{ title: clinic.name }} />
      <ScrollView contentContainerStyle={{ padding: 20, gap: 14, maxWidth: 560, width: '100%', alignSelf: 'center' }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
          <Muted>{clinic.doctor ?? ''}</Muted>
          <Muted>● Live{updatedAt ? ` · ${new Date(updatedAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}` : ''}</Muted>
        </View>
        <LedPanel number={base.current} />
        {queue.paused && <Notice text={`${T.paused.en}${queue.notice ? ': ' + queue.notice : ''} · ${T.paused.te}`} />}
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
            {m.mine === 'waiting' && backend.mode === 'live' && (
              <Card>
                <Button label={T.alertMe.en} onPress={alertMe} busy={alert.busy} />
                {alert.msg && <Muted>{alert.msg}</Muted>}
              </Card>
            )}
            <Button label="Use a different token number" onPress={() => router.setParams({ t: '' })} />
          </>
        ) : (
          <Card>
            <Field label={`${T.tokenNumber.en} · ${T.tokenNumber.te}`} value={entry} onChangeText={v => setEntry(v.replace(/\D/g, ''))} keyboardType="number-pad" maxLength={4} />
            <Button kind="primary" label="Track my token" disabled={!entry} onPress={() => router.setParams({ t: entry })} />
            <Muted>{base.waiting.length} people waiting now.</Muted>
          </Card>
        )}
      </ScrollView>
    </Screen>
  );
}

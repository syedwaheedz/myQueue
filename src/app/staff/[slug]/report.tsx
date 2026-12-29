import React, { useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, Share, Text, View } from 'react-native';
import { Stack, useLocalSearchParams } from 'expo-router';
import { Button, Card, Muted, Notice, Screen, SectionTitle, page } from '../../../components/ui';
import { usePlace } from '../../../lib/useQueue';
import { backend } from '../../../lib/backend';
import type { DayStats } from '../../../lib/queue';
import { usePalette } from '../../../lib/theme';

const RANGES = [7, 14, 30] as const;

export default function Report() {
  const p = usePalette();
  const { slug } = useLocalSearchParams<{ slug: string }>();
  const { place, error } = usePlace(slug);
  const [days, setDays] = useState<number>(7);
  const [rows, setRows] = useState<DayStats[] | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (!place) return;
    setRows(null);
    backend.stats(place, days).then(r => { setRows(r); setErr(null); }).catch(e => setErr(e instanceof Error ? e.message : 'Could not load the report.'));
  }, [place, days]);

  const total = useMemo(() => (rows ?? []).reduce((a, r) => ({
    issued: a.issued + r.issued, served: a.served + r.served, skipped: a.skipped + r.skipped, self: a.self + r.selfJoined, home: a.home + r.homeBooked,
  }), { issued: 0, served: 0, skipped: 0, self: 0, home: 0 }), [rows]);
  const waits = (rows ?? []).filter(r => r.avgWaitMinutes != null);
  const avgWait = waits.length ? Math.round(waits.reduce((a, r) => a + (r.avgWaitMinutes ?? 0), 0) / waits.length) : null;

  if (error) return <Screen style={{ padding: 20 }}><Notice text={error} /></Screen>;
  if (!place) return <Screen style={{ padding: 20 }}><Muted>Loading…</Muted></Screen>;

  const csv = () => ['day,queue,tokens,served,not here,joined by QR,booked from home,avg wait (min)',
    ...(rows ?? []).map(r => [r.day, `"${r.queueName.replace(/"/g, "'")}"`, r.issued, r.served, r.skipped, r.selfJoined, r.homeBooked, r.avgWaitMinutes ?? ''].join(','))].join('\n');
  const Stat = ({ label, value }: { label: string; value: string | number }) => (
    <Card style={{ flexGrow: 1, flexBasis: 140 }}><Muted>{label}</Muted><Text style={{ fontSize: 30, fontWeight: '800', color: p.ink }}>{value}</Text></Card>
  );

  return (
    <Screen>
      <Stack.Screen options={{ title: `${place.name} report` }} />
      <ScrollView contentContainerStyle={page}>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          {RANGES.map(d => (
            <Pressable key={d} accessibilityRole="tab" accessibilityState={{ selected: d === days }} onPress={() => setDays(d)}
              style={{ minHeight: 44, paddingHorizontal: 16, borderRadius: 22, justifyContent: 'center', backgroundColor: d === days ? p.act : p.panel }}>
              <Text style={{ color: d === days ? p.actInk : p.ink, fontWeight: '700' }}>Last {d} days</Text>
            </Pressable>
          ))}
        </View>
        {err && <Notice text={err} />}
        {backend.mode === 'demo' && <Muted>The demo shows today only.</Muted>}
        {!rows ? <Muted>Loading…</Muted> : (
          <>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
              <Stat label="Tokens" value={total.issued} />
              <Stat label="Served" value={total.served} />
              <Stat label="Joined by QR" value={total.issued ? `${Math.round((100 * total.self) / total.issued)}%` : '–'} />
              {total.home > 0 && <Stat label="Booked from home" value={total.home} />}
              <Stat label="Average wait" value={avgWait != null ? `${avgWait} min` : '–'} />
            </View>
            <Card>
              <SectionTitle>By day</SectionTitle>
              {rows.length === 0 && <Muted>No tokens in this period yet.</Muted>}
              {rows.map(r => (
                <View key={`${r.day}-${r.queueName}`} style={{ flexDirection: 'row', borderTopWidth: 1, borderColor: p.line, paddingVertical: 8, gap: 8 }}>
                  <Text style={{ width: 92, color: p.ink, fontWeight: '600' }}>{r.day.slice(5)}</Text>
                  <Text style={{ flex: 1, color: p.mute }} numberOfLines={1}>{r.queueName}</Text>
                  <Text style={{ color: p.ink }}>{r.served}/{r.issued}{r.skipped ? ` · ${r.skipped} not here` : ''}{r.homeBooked ? ` · ${r.homeBooked} home` : ''}{r.avgWaitMinutes != null ? ` · ${Math.round(r.avgWaitMinutes)}m` : ''}</Text>
                </View>
              ))}
            </Card>
            <Button label="Share as spreadsheet text (CSV)" disabled={!rows.length} onPress={() => Share.share({ message: csv() })} />
            <Muted style={{ fontSize: 13 }}>Average wait is from getting a token to being called. Names and numbers are not kept after each day.</Muted>
          </>
        )}
      </ScrollView>
    </Screen>
  );
}

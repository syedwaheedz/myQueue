import React, { useCallback, useEffect, useState } from 'react';
import { Image, ScrollView, Switch, Text, View } from 'react-native';
import { Stack, useLocalSearchParams } from 'expo-router';
import * as ImagePicker from 'expo-image-picker';
import { Button, Card, Field, Muted, Notice, PlaceHeader, Screen, SectionTitle, SmallButton, page } from '../../../components/ui';
import { usePlace } from '../../../lib/useQueue';
import { backend, type LogoFile, type QueueInput, type Role, type StaffMember } from '../../../lib/backend';
import type { Place, Queue } from '../../../lib/queue';
import { confirm, notify } from '../../../lib/confirm';
import { usePalette } from '../../../lib/theme';

const msg = (e: unknown) => (e instanceof Error ? e.message : 'Please try again.');

export default function Settings() {
  const { slug } = useLocalSearchParams<{ slug: string }>();
  const { place, queues, error, reload } = usePlace(slug);
  if (error) return <Screen style={{ padding: 20 }}><Notice text={error} /></Screen>;
  if (!place) return <Screen style={{ padding: 20 }}><Muted>Loading…</Muted></Screen>;
  return (
    <Screen>
      <Stack.Screen options={{ title: `${place.name} settings` }} />
      <ScrollView contentContainerStyle={page} keyboardShouldPersistTaps="handled">
        {backend.mode === 'demo' && <Notice text="Changes need the live service. The demo place is read-only." />}
        <PlaceDetails place={place} onSaved={reload} />
        <Queues place={place} queues={queues} onSaved={reload} />
        <Staff place={place} />
      </ScrollView>
    </Screen>
  );
}

function PlaceDetails({ place, onSaved }: { place: Place; onSaved: () => void }) {
  const [name, setName] = useState(place.name);
  const [address, setAddress] = useState(place.address ?? '');
  const [logo, setLogo] = useState<LogoFile | null>(null);
  const [busy, setBusy] = useState(false);
  const pick = async () => {
    const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsEditing: true, aspect: [1, 1], quality: 0.7 });
    if (!r.canceled && r.assets[0]) setLogo({ uri: r.assets[0].uri, mimeType: r.assets[0].mimeType });
  };
  return (
    <Card>
      <SectionTitle>Place details</SectionTitle>
      <PlaceHeader name={name || place.name} address={address} logoUrl={logo?.uri ?? place.logoUrl} />
      <Field label="Name" value={name} onChangeText={setName} maxLength={80} />
      <Field label="Address (shown on the poster)" value={address} onChangeText={setAddress} maxLength={160} />
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <Button label={place.logoUrl || logo ? 'Change logo' : 'Add logo'} onPress={pick} />
        <Button kind="primary" label="Save" busy={busy} disabled={name.trim().length < 2} onPress={async () => {
          setBusy(true);
          try { await backend.updatePlace(place, name, address, logo ?? undefined); setLogo(null); onSaved(); notify('Saved', 'Your place details are updated.'); }
          catch (e) { notify('Could not save', msg(e)); }
          setBusy(false);
        }} />
      </View>
      <Muted style={{ fontSize: 13 }}>Square PNG or JPG under 512 KB works best.</Muted>
    </Card>
  );
}

const blank: QueueInput = { code: '', name: '', avgMinutes: 8, selfJoin: true, dailyLimit: null, active: true, dailyQr: true, remoteBooking: false, remoteLimit: null, confirmAhead: 3, confirmMinutes: 5 };
const toInput = (q: Queue): QueueInput => ({
  id: q.id, code: q.code, name: q.name, avgMinutes: q.avgMinutes, selfJoin: q.selfJoin, dailyLimit: q.dailyLimit, active: q.active,
  dailyQr: q.dailyQr, remoteBooking: q.remoteBooking, remoteLimit: q.remoteLimit, confirmAhead: q.confirmAhead, confirmMinutes: q.confirmMinutes,
});
const autoCode = (n: string) => n.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 30);

function Queues({ place, queues, onSaved }: { place: Place; queues: Queue[]; onSaved: () => void }) {
  const p = usePalette();
  const [edit, setEdit] = useState<QueueInput | null>(null);
  return (
    <Card>
      <SectionTitle>Queues ({queues.length})</SectionTitle>
      <Muted>Make one queue for each doctor, counter or section, such as "Men's section" or "Lab tests". Each gets its own poster.</Muted>
      {queues.map(q => (
        <View key={q.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, borderTopWidth: 1, borderColor: p.line, paddingVertical: 8 }}>
          <View style={{ flex: 1 }}>
            <Text style={{ color: p.ink, fontWeight: '700', fontSize: 16 }}>{q.name}{q.active ? '' : ' (off)'}</Text>
            <Muted style={{ fontSize: 13 }}>{q.avgMinutes} min each · {q.selfJoin ? (q.dailyQr ? 'daily QR' : 'fixed QR') : 'desk only'}{q.remoteBooking ? ' · WhatsApp booking' : ''}{q.confirmAhead ? ` · confirm when ${q.confirmAhead} ahead` : ''}{q.dailyLimit ? ` · ${q.dailyLimit} a day` : ''}</Muted>
          </View>
          <SmallButton label="Edit" onPress={() => setEdit(toInput(q))} />
        </View>
      ))}
      {edit ? <QueueForm place={place} value={edit} onDone={saved => { setEdit(null); if (saved) onSaved(); }} />
        : <Button label="Add a queue" onPress={() => setEdit({ ...blank })} disabled={queues.length >= 12} />}
    </Card>
  );
}

function QueueForm({ place, value, onDone }: { place: Place; value: QueueInput; onDone: (saved: boolean) => void }) {
  const p = usePalette();
  const [v, setV] = useState(value);
  const [limit, setLimit] = useState(value.dailyLimit ? String(value.dailyLimit) : '');
  const [homeLimit, setHomeLimit] = useState(value.remoteLimit ? String(value.remoteLimit) : '');
  const [busy, setBusy] = useState(false);
  const isNew = !value.id;
  const valid = v.name.trim().length > 0 && /^[a-z0-9-]{1,30}$/.test(v.code);
  const toggle = (label: string, on: boolean, set: (b: boolean) => void) => (
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 44 }}>
      <Text style={{ color: p.ink, fontSize: 16, flex: 1 }}>{label}</Text>
      <Switch value={on} onValueChange={set} accessibilityLabel={label} />
    </View>
  );
  return (
    <View style={{ gap: 10, borderTopWidth: 1, borderColor: p.line, paddingTop: 10 }}>
      <Field label="Queue name" value={v.name} onChangeText={n => setV({ ...v, name: n, code: isNew ? autoCode(n) : v.code })} maxLength={60} placeholder="Men's section" />
      {isNew && <Field label="Short code for its link" value={v.code} onChangeText={c => setV({ ...v, code: c.toLowerCase().replace(/[^a-z0-9-]/g, '') })} autoCapitalize="none" maxLength={30} />}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
        <Field label="Usual minutes per person" value={String(v.avgMinutes)} onChangeText={t => setV({ ...v, avgMinutes: Math.min(120, Math.max(1, Number(t.replace(/\D/g, '')) || 1)) })} keyboardType="number-pad" maxLength={3} />
        <Field label="Tokens a day (blank for no limit)" value={limit} onChangeText={t => setLimit(t.replace(/\D/g, ''))} keyboardType="number-pad" maxLength={4} />
      </View>
      {toggle('People can join by scanning the QR', v.selfJoin, b => setV({ ...v, selfJoin: b }))}
      {v.selfJoin && toggle('New QR every day (old photos and printouts stop working)', v.dailyQr, b => setV({ ...v, dailyQr: b }))}
      {toggle('People can book from home on WhatsApp', v.remoteBooking, b => setV({ ...v, remoteBooking: b }))}
      {v.remoteBooking && <Field label="Home bookings a day (blank for no limit)" value={homeLimit} onChangeText={t => setHomeLimit(t.replace(/\D/g, ''))} keyboardType="number-pad" maxLength={4} />}
      {toggle('Ask people to confirm before their turn', v.confirmAhead > 0, b => setV({ ...v, confirmAhead: b ? 3 : 0 }))}
      {v.confirmAhead > 0 && (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
          <Field label="Ask when this many are ahead" value={String(v.confirmAhead)}
            onChangeText={t => setV({ ...v, confirmAhead: Math.min(20, Math.max(1, Number(t.replace(/\D/g, '')) || 1)) })} keyboardType="number-pad" maxLength={2} />
          <Field label="Minutes to answer" value={String(v.confirmMinutes)}
            onChangeText={t => setV({ ...v, confirmMinutes: Math.min(60, Math.max(1, Number(t.replace(/\D/g, '')) || 1)) })} keyboardType="number-pad" maxLength={2} />
        </View>
      )}
      {v.confirmAhead > 0 && <Muted style={{ fontSize: 13 }}>People with alerts on get "Please confirm you are coming" when {v.confirmAhead} are ahead. No answer in {v.confirmMinutes} minutes: one reminder. No answer {v.confirmMinutes} minutes after that: the token is cancelled. They can turn it back on and go in next. Tokens with no alerts are never cancelled.</Muted>}
      {toggle('Queue is switched on', v.active, b => setV({ ...v, active: b }))}
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <Button label="Cancel" onPress={() => onDone(false)} />
        <Button kind="primary" label={isNew ? 'Add queue' : 'Save queue'} busy={busy} disabled={!valid} onPress={async () => {
          setBusy(true);
          try { await backend.saveQueue(place, { ...v, dailyLimit: limit ? Math.min(9999, Number(limit)) : null, remoteLimit: homeLimit ? Math.min(9999, Number(homeLimit)) : null }); onDone(true); }
          catch (e) { notify('Could not save', msg(e)); setBusy(false); }
        }} />
      </View>
    </View>
  );
}

function Staff({ place }: { place: Place }) {
  const p = usePalette();
  const [list, setList] = useState<StaffMember[]>([]);
  const [me, setMe] = useState<string | null>(null);
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<Role>('desk');
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    try { setList(await backend.listStaff(place)); setMe(await backend.currentEmail()); } catch { /* shown as empty */ }
  }, [place]);
  useEffect(() => { load(); }, [load]);
  return (
    <Card>
      <SectionTitle>Staff</SectionTitle>
      <Muted>Front-desk staff can give tokens and call people. Owners can also change settings and staff.</Muted>
      {list.map(s => (
        <View key={s.userId} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, borderTopWidth: 1, borderColor: p.line, paddingVertical: 8 }}>
          <Text style={{ flex: 1, color: p.ink }} numberOfLines={1}>{s.email} · {s.role === 'owner' ? 'owner' : 'front desk'}</Text>
          {s.email !== me && <SmallButton label="Remove" onPress={async () => {
            if (!(await confirm('Remove staff?', `${s.email} will no longer be able to run queues here.`, 'Remove'))) return;
            try { await backend.removeStaff(place, s.userId); load(); } catch (e) { notify('Could not remove', msg(e)); }
          }} />}
        </View>
      ))}
      <Field label="Add by email (they sign in to the app once first)" value={email} onChangeText={setEmail} keyboardType="email-address" autoCapitalize="none" />
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <Button label={role === 'desk' ? 'Role: front desk' : 'Role: owner'} onPress={() => setRole(role === 'desk' ? 'owner' : 'desk')} />
        <Button kind="primary" label="Add" busy={busy} disabled={!/^\S+@\S+\.\S+$/.test(email)} onPress={async () => {
          setBusy(true);
          try {
            const ok = await backend.addStaff(place, email, role);
            notify(ok ? 'Added' : 'Not found', ok ? `${email} can now work here.` : `${email} has not signed in to the app yet. Ask them to sign in once, then add them again.`);
            if (ok) { setEmail(''); load(); }
          } catch (e) { notify('Could not add', msg(e)); }
          setBusy(false);
        }} />
      </View>
    </Card>
  );
}

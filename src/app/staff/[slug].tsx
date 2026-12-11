import React, { useEffect, useState } from 'react';
import { Linking, Modal, Pressable, ScrollView, Share, Text, View } from 'react-native';
import { Stack, router, useLocalSearchParams } from 'expo-router';
import { Bi, Button, Card, Field, LedPanel, Muted, Notice, Screen } from '../../components/ui';
import { QrCode } from '../../components/QrCode';
import { useQueue } from '../../lib/useQueue';
import { summarise, waNumber, type Token } from '../../lib/queue';
import { backend, type StaffClinic } from '../../lib/backend';
import { patientLink } from '../../lib/config';
import { confirm, notify } from '../../lib/confirm';
import { usePalette } from '../../lib/theme';

export default function FrontDesk() {
  const p = usePalette();
  const { slug } = useLocalSearchParams<{ slug: string }>();
  const { clinic, queue, error, refresh } = useQueue(slug, true);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [issued, setIssued] = useState<Token | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [pauseOpen, setPauseOpen] = useState(false);
  const [note, setNote] = useState('');
  const [role, setRole] = useState<StaffClinic['role'] | null>(null);
  const [staffEmail, setStaffEmail] = useState('');

  useEffect(() => { backend.myClinics().then(cs => setRole(cs.find(c => c.slug === slug)?.role ?? null)).catch(() => setRole(null)); }, [slug]);

  if (error) return <Screen style={{ padding: 20 }}><Notice text={error} /></Screen>;
  if (!clinic || !queue) return <Screen style={{ padding: 20 }}><Muted>Loading…</Muted></Screen>;
  const m = summarise(queue, clinic);

  const act = async (key: string, f: () => Promise<unknown>) => {
    setBusy(key);
    try { await f(); await refresh(); }
    catch (e) { notify('Could not do that', e instanceof Error ? e.message : 'Please check the internet connection and try again.'); }
    setBusy(null);
  };
  const waMessage = (t: Token) =>
    `${clinic.name}: your token is ${t.number}. Track it live: ${patientLink(clinic.slug, t.number)}\nమీ టోకెన్ నంబర్ ${t.number}. ఇక్కడ లైవ్‌గా చూడండి.`;
  const sendWa = (t: Token) => {
    const num = waNumber(t.phone);
    Linking.openURL(`https://wa.me/${num}?text=${encodeURIComponent(waMessage(t))}`).catch(() => notify('WhatsApp', 'Could not open WhatsApp on this phone.'));
  };

  const Row = ({ t, action }: { t: Token; action: React.ReactNode }) => (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, borderTopWidth: 1, borderColor: p.line, paddingVertical: 8 }}>
      <Text style={{ width: 52, fontSize: 22, fontWeight: '800', color: p.ink }}>{t.number}</Text>
      <Text numberOfLines={1} style={{ flex: 1, color: p.mute }}>{t.name || 'No name'}{t.phone ? ` · ${t.phone}` : ''}</Text>
      {action}
    </View>
  );
  const small = (label: string, onPress: () => void) => (
    <Pressable accessibilityRole="button" onPress={onPress} style={{ minHeight: 44, paddingHorizontal: 12, borderRadius: 10, borderWidth: 1, borderColor: p.line, justifyContent: 'center' }}>
      <Text style={{ color: p.ink, fontWeight: '600' }}>{label}</Text>
    </Pressable>
  );

  return (
    <Screen>
      <Stack.Screen options={{ title: clinic.name }} />
      <ScrollView contentContainerStyle={{ padding: 16, gap: 14, maxWidth: 720, width: '100%', alignSelf: 'center' }}>
        <Muted>{clinic.doctor ?? ''} · {queue.day} · {queue.lastIssued} tokens today{backend.mode === 'demo' ? ' · demo' : ''}</Muted>
        <LedPanel number={m.current} size={110} />
        {queue.paused && <Notice text={`Queue paused${queue.notice ? ': ' + queue.notice : ''}`} />}
        <Button kind="primary" big label={m.waiting.length ? `Next → ${m.waiting[0].number}` : 'Nobody waiting'} disabled={!m.waiting.length} busy={busy === 'next'} onPress={() => act('next', () => backend.next(clinic, false))} />
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <Button label={m.serving ? `Skip ${m.serving.number}` : 'Skip'} disabled={!m.serving} busy={busy === 'skip'} onPress={() => act('skip', () => backend.next(clinic, true))} />
          <Button label={queue.paused ? 'Resume queue' : 'Pause queue'} busy={busy === 'pause'} onPress={() => queue.paused ? act('pause', () => backend.pause(clinic, false, '')) : setPauseOpen(true)} />
        </View>

        <Card>
          <Bi en="New token" te="కొత్త టోకెన్" size={18} />
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
            <Field label="Name (optional)" value={name} onChangeText={setName} maxLength={60} />
            <Field label="WhatsApp number (optional)" value={phone} onChangeText={setPhone} keyboardType="phone-pad" maxLength={16} placeholder="10 digits" />
          </View>
          <Button kind="primary" label={`Issue token ${queue.lastIssued + 1}`} busy={busy === 'issue'} onPress={() => act('issue', async () => {
            const n = await backend.issue(clinic, name, phone);
            setIssued({ number: n, status: 'waiting', name: name.trim(), phone: phone.replace(/[^0-9+]/g, '') });
            setName(''); setPhone('');
          })} />
          {issued && (
            <View style={{ borderWidth: 2, borderStyle: 'dashed', borderColor: p.act, borderRadius: 12, padding: 12, gap: 8 }}>
              <Text style={{ color: p.ink, fontSize: 16 }}>Token <Text style={{ fontSize: 34, fontWeight: '800', color: p.act }}>{issued.number}</Text>{issued.name ? ` for ${issued.name}` : ''}</Text>
              {issued.phone ? <Button kind="primary" label="Send on WhatsApp" onPress={() => sendWa(issued)} />
                : <Button label="Share tracking link" onPress={() => Share.share({ message: waMessage(issued) })} />}
            </View>
          )}
        </Card>

        <Card>
          <Text style={{ fontSize: 18, fontWeight: '700', color: p.ink }}>Waiting ({m.waiting.length})</Text>
          {m.waiting.length ? m.waiting.map(t => <Row key={t.number} t={t} action={t.phone ? small('WhatsApp', () => sendWa(t)) : null} />) : <Muted>Nobody waiting.</Muted>}
        </Card>
        <Card>
          <Text style={{ fontSize: 18, fontWeight: '700', color: p.ink }}>Skipped ({m.skipped.length})</Text>
          {m.skipped.length ? m.skipped.map(t => <Row key={t.number} t={t} action={small('Recall', () => act('recall', () => backend.recall(clinic, t.number)))} />) : <Muted>Tap Skip when a patient is not there; recall them here when they return.</Muted>}
        </Card>

        <Card style={{ alignItems: 'center' }}>
          <Bi en="Clinic QR code for patients" te="రోగుల కోసం క్లినిక్ QR కోడ్" size={16} />
          <QrCode value={patientLink(clinic.slug)} size={200} />
          <Muted style={{ textAlign: 'center' }}>Print this or show it at the desk. It opens the live token page with no app needed.</Muted>
          <View style={{ flexDirection: 'row', gap: 10, alignSelf: 'stretch' }}>
            <Button label="Share link" onPress={() => Share.share({ message: patientLink(clinic.slug) })} />
            <Button label="Display board" onPress={() => router.push({ pathname: '/board/[slug]', params: { slug: clinic.slug } })} />
          </View>
        </Card>

        {role === 'owner' && backend.mode === 'live' && (
          <Card>
            <Text style={{ fontSize: 18, fontWeight: '700', color: p.ink }}>Add front-desk staff</Text>
            <Muted>They sign in to the app once with their email, then you add them here.</Muted>
            <Field label="Staff email" value={staffEmail} onChangeText={setStaffEmail} keyboardType="email-address" autoCapitalize="none" />
            <Button label="Add to this clinic" busy={busy === 'staff'} disabled={!/^\S+@\S+\.\S+$/.test(staffEmail)} onPress={() => act('staff', async () => {
              const ok = await backend.addStaff(clinic, staffEmail);
              notify(ok ? 'Added' : 'Not found', ok ? `${staffEmail} can now run this queue.` : `${staffEmail} has not signed in to the app yet.`);
              if (ok) setStaffEmail('');
            })} />
          </Card>
        )}

        <Card>
          <Text style={{ fontSize: 18, fontWeight: '700', color: p.ink }}>End of day</Text>
          <Muted>The queue starts again from 1 each new day by itself. Use this to clear it now.</Muted>
          <Button kind="danger" label="Start new day" busy={busy === 'reset'} onPress={async () => {
            if (await confirm('Start a new day?', "This clears all of today's tokens and starts again from 1.", 'Clear')) act('reset', () => backend.startDay(clinic));
          }} />
        </Card>
      </ScrollView>

      <Modal visible={pauseOpen} transparent animationType="fade" onRequestClose={() => setPauseOpen(false)}>
        <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'center', padding: 20 }}>
          <Card style={{ backgroundColor: p.bg }}>
            <Text style={{ fontSize: 18, fontWeight: '700', color: p.ink }}>Pause the queue</Text>
            <Field label="Message for patients (optional)" value={note} onChangeText={setNote} maxLength={140} placeholder="Doctor back at 6 PM" />
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <Button label="Cancel" onPress={() => setPauseOpen(false)} />
              <Button kind="primary" label="Pause" onPress={() => { setPauseOpen(false); act('pause', () => backend.pause(clinic, true, note)); setNote(''); }} />
            </View>
          </Card>
        </View>
      </Modal>
    </Screen>
  );
}

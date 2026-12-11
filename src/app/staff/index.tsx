import React, { useCallback, useEffect, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { router } from 'expo-router';
import { Button, Card, Field, H1, Muted, Notice, Screen, SectionTitle, page } from '../../components/ui';
import { backend, type StaffPlace } from '../../lib/backend';
import { confirm, notify } from '../../lib/confirm';
import { usePalette } from '../../lib/theme';

export default function StaffHome() {
  const [email, setEmail] = useState<string | null | undefined>(undefined);
  const [places, setPlaces] = useState<StaffPlace[]>([]);
  const [err, setErr] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const e = await backend.currentEmail();
      setEmail(e);
      setPlaces(e ? await backend.myPlaces() : []);
      setErr(null);
    } catch (x) { setErr(x instanceof Error ? x.message : 'Could not load your places.'); }
  }, []);
  useEffect(() => { load(); return backend.onAuthChange(load); }, [load]);

  if (email === undefined) return <Screen style={{ padding: 20 }}><Muted>Loading…</Muted></Screen>;
  if (!email) return <SignIn onDone={load} />;
  return (
    <Screen>
      <ScrollView contentContainerStyle={[page, { maxWidth: 560, padding: 20 }]}>
        <Muted>Signed in as {email}{backend.mode === 'demo' ? ' (demo)' : ''}</Muted>
        {err && <Notice text={err} />}
        <H1>Your places</H1>
        {places.length === 0 && <Muted>You are not on any staff list yet. Add your place below, or ask the owner to add {email}.</Muted>}
        {places.map(c => (
          <Button key={c.id} kind="primary" label={`${c.name}${c.role === 'owner' ? ' (owner)' : ''}`} onPress={() => router.push({ pathname: '/staff/[slug]', params: { slug: c.slug } })} />
        ))}
        {backend.mode === 'live' && <NewPlace onCreated={load} />}
        {backend.mode === 'live' && <Account email={email} />}
      </ScrollView>
    </Screen>
  );
}

function SignIn({ onDone }: { onDone: () => void }) {
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const run = async (f: () => Promise<void>) => { setBusy(true); setErr(null); try { await f(); } catch (x) { setErr(x instanceof Error ? x.message : 'Something went wrong.'); } setBusy(false); };
  return (
    <Screen>
      <ScrollView contentContainerStyle={[page, { maxWidth: 480, padding: 20 }]} keyboardShouldPersistTaps="handled">
        <H1>Business sign in</H1>
        <Muted>We email you a 6-digit code. No password needed.</Muted>
        {err && <Notice text={err} />}
        <Field label="Email" value={email} onChangeText={setEmail} keyboardType="email-address" autoCapitalize="none" autoComplete="email" editable={!sent} />
        {!sent ? (
          <Button kind="primary" label="Email me a code" busy={busy} disabled={!/^\S+@\S+\.\S+$/.test(email)} onPress={() => run(async () => { await backend.sendCode(email); setSent(true); })} />
        ) : (
          <View style={{ gap: 12 }}>
            <Field label="6-digit code" value={code} onChangeText={v => setCode(v.replace(/\D/g, ''))} keyboardType="number-pad" maxLength={6} autoComplete="one-time-code" textContentType="oneTimeCode" />
            <Button kind="primary" label="Sign in" busy={busy} disabled={code.length < 6} onPress={() => run(async () => { await backend.verifyCode(email, code); onDone(); })} />
            <Button label="Use a different email" onPress={() => { setSent(false); setCode(''); }} />
          </View>
        )}
        <Muted style={{ fontSize: 13 }}>By signing in you agree to keep visitors' names and numbers private and use them only to call people in.</Muted>
      </ScrollView>
    </Screen>
  );
}

const autoSlug = (n: string) => n.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40);

function NewPlace({ onCreated }: { onCreated: () => void }) {
  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [address, setAddress] = useState('');
  const [queueName, setQueueName] = useState('General');
  const [avg, setAvg] = useState('8');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const valid = name.trim().length > 1 && /^[a-z0-9-]{3,40}$/.test(slug) && queueName.trim().length > 0;
  return (
    <Card>
      <SectionTitle>Add your place</SectionTitle>
      <Muted>You become its owner. You can add more queues, a logo and staff later.</Muted>
      {err && <Notice text={err} />}
      <Field label="Name, as on your board" value={name} onChangeText={v => { setName(v); setSlug(autoSlug(v)); }} maxLength={80} placeholder="Sai Clinic" />
      <Field label="Short code for links (letters, numbers, dashes)" value={slug} onChangeText={v => setSlug(v.toLowerCase().replace(/[^a-z0-9-]/g, ''))} autoCapitalize="none" maxLength={40} />
      <Field label="Address (shown on the poster)" value={address} onChangeText={setAddress} maxLength={160} placeholder="Near Clock Tower, Mahabubnagar" />
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
        <Field label="First queue name" value={queueName} onChangeText={setQueueName} maxLength={60} placeholder="General, Dr. Rao, Men's section" />
        <Field label="Usual minutes per person" value={avg} onChangeText={v => setAvg(v.replace(/\D/g, ''))} keyboardType="number-pad" maxLength={3} />
      </View>
      <Button kind="primary" label="Create" busy={busy} disabled={!valid} onPress={async () => {
        setBusy(true); setErr(null);
        try {
          await backend.createPlace(slug, name, address, queueName, Math.min(120, Math.max(1, Number(avg) || 8)));
          setName(''); setSlug(''); setAddress(''); setQueueName('General'); onCreated();
        } catch (x) { setErr(x instanceof Error ? x.message : 'Could not create the place.'); }
        setBusy(false);
      }} />
    </Card>
  );
}

function Account({ email }: { email: string }) {
  const p = usePalette();
  return (
    <Card>
      <SectionTitle>Account</SectionTitle>
      <Button label="Sign out" onPress={() => backend.signOut()} />
      <Text accessibilityRole="link" onPress={() => router.push('/privacy')} style={{ color: p.act, paddingVertical: 6 }}>Privacy policy</Text>
      <Button kind="danger" label="Delete my account" onPress={async () => {
        const ok = await confirm('Delete your account?',
          `This removes ${email} and every place where you are the only owner, with all its queues and history. It cannot be undone.`, 'Delete');
        if (!ok) return;
        try { await backend.deleteAccount(); notify('Account deleted', 'Your account and its data were removed.'); router.replace('/'); }
        catch (x) { notify('Could not delete', x instanceof Error ? x.message : 'Please try again.'); }
      }} />
    </Card>
  );
}

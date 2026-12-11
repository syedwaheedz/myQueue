import React, { useCallback, useEffect, useState } from 'react';
import { ScrollView, View } from 'react-native';
import { router } from 'expo-router';
import { Button, Card, Field, H1, Muted, Notice, Screen } from '../../components/ui';
import { backend, type StaffClinic } from '../../lib/backend';

export default function StaffHome() {
  const [email, setEmail] = useState<string | null | undefined>(undefined);
  const [clinics, setClinics] = useState<StaffClinic[]>([]);
  const [err, setErr] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const e = await backend.currentEmail();
      setEmail(e);
      setClinics(e ? await backend.myClinics() : []);
      setErr(null);
    } catch (x) { setErr(x instanceof Error ? x.message : 'Could not load your clinics.'); }
  }, []);
  useEffect(() => { load(); return backend.onAuthChange(load); }, [load]);

  if (email === undefined) return <Screen style={{ padding: 20 }}><Muted>Loading…</Muted></Screen>;
  if (!email) return <SignIn onDone={load} />;
  return (
    <Screen>
      <ScrollView contentContainerStyle={{ padding: 20, gap: 14, maxWidth: 560, width: '100%', alignSelf: 'center' }}>
        <Muted>Signed in as {email}</Muted>
        {err && <Notice text={err} />}
        <H1>Your clinics</H1>
        {clinics.length === 0 && <Muted>You are not on any clinic's staff list yet. Create your clinic below, or ask the clinic owner to add {email}.</Muted>}
        {clinics.map(c => (
          <Button key={c.id} kind="primary" label={`${c.name}${c.role === 'owner' ? ' (owner)' : ''}`} onPress={() => router.push({ pathname: '/staff/[slug]', params: { slug: c.slug } })} />
        ))}
        {backend.mode === 'live' && <NewClinic onCreated={load} />}
        {backend.mode === 'live' && <Button label="Sign out" onPress={() => backend.signOut()} />}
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
      <ScrollView contentContainerStyle={{ padding: 20, gap: 14, maxWidth: 480, width: '100%', alignSelf: 'center' }}>
        <H1>Staff sign in</H1>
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
      </ScrollView>
    </Screen>
  );
}

function NewClinic({ onCreated }: { onCreated: () => void }) {
  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [doctor, setDoctor] = useState('');
  const [avg, setAvg] = useState('8');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const autoSlug = (n: string) => n.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40);
  const valid = name.trim().length > 1 && /^[a-z0-9-]{3,40}$/.test(slug);
  return (
    <Card>
      <Muted>Create a clinic (you become its owner)</Muted>
      {err && <Notice text={err} />}
      <Field label="Clinic name" value={name} onChangeText={v => { setName(v); setSlug(autoSlug(v)); }} />
      <Field label="Clinic code (used in links, letters and dashes)" value={slug} onChangeText={v => setSlug(v.toLowerCase().replace(/[^a-z0-9-]/g, ''))} autoCapitalize="none" />
      <Field label="Doctor (optional)" value={doctor} onChangeText={setDoctor} />
      <Field label="Usual minutes per patient" value={avg} onChangeText={v => setAvg(v.replace(/\D/g, ''))} keyboardType="number-pad" maxLength={3} />
      <Button kind="primary" label="Create clinic" busy={busy} disabled={!valid} onPress={async () => {
        setBusy(true); setErr(null);
        try { await backend.createClinic(slug, name, doctor, Math.min(120, Math.max(1, Number(avg) || 8))); setName(''); setSlug(''); setDoctor(''); onCreated(); }
        catch (x) { const m = x instanceof Error ? x.message : ''; setErr(/duplicate|unique/i.test(m) ? 'That clinic code is taken. Try another.' : m || 'Could not create the clinic.'); }
        setBusy(false);
      }} />
    </Card>
  );
}

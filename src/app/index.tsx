import React, { useEffect, useState } from 'react';
import { Platform, ScrollView, View } from 'react-native';
import { router } from 'expo-router';
import { Bi, Button, Card, Field, H1, Muted, Screen } from '../components/ui';
import { backend } from '../lib/backend';
import { getJSON } from '../lib/storage';
import { T } from '../lib/i18n';

type Recent = { slug: string; token: number; name: string; day: string };

export default function Home() {
  const [slug, setSlug] = useState(backend.mode === 'demo' ? 'demo' : '');
  const [token, setToken] = useState('');
  const [recent, setRecent] = useState<Recent | null>(null);
  useEffect(() => { getJSON<Recent>('recent-token').then(setRecent); }, []);
  const go = () => {
    const s = slug.trim().toLowerCase();
    if (!s) return;
    router.push({ pathname: '/q/[slug]', params: token ? { slug: s, t: token } : { slug: s } });
  };
  return (
    <Screen>
      <ScrollView contentContainerStyle={{ padding: 20, gap: 16, maxWidth: 560, width: '100%', alignSelf: 'center' }}>
        <View style={{ gap: 4 }}>
          <H1>Wait outside, not in the queue</H1>
          <Muted>See the live token at your clinic and come in when your number is close.</Muted>
          {backend.mode === 'demo' && <Muted>Demo mode: data stays on this phone. Use clinic code "demo".</Muted>}
        </View>
        {recent && (
          <Card>
            <Muted>Continue tracking</Muted>
            <Button kind="primary" label={`Token ${recent.token} at ${recent.name}`} onPress={() => router.push({ pathname: '/q/[slug]', params: { slug: recent.slug, t: String(recent.token) } })} />
          </Card>
        )}
        <Card>
          <Bi en="I'm a patient" te="నేను రోగిని" size={18} />
          {Platform.OS !== 'web' && <Button kind="primary" label="Scan the clinic's QR code" onPress={() => router.push('/scan')} />}
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
            <Field label="Clinic code" value={slug} onChangeText={setSlug} autoCapitalize="none" autoCorrect={false} placeholder="sai-clinic" />
            <Field label={`${T.tokenNumber.en} (optional)`} value={token} onChangeText={v => setToken(v.replace(/\D/g, ''))} keyboardType="number-pad" maxLength={4} />
          </View>
          <Button label="See live token" onPress={go} disabled={!slug.trim()} />
        </Card>
        <Card>
          <Bi en="I work at a clinic" te="నేను క్లినిక్‌లో పనిచేస్తాను" size={18} />
          <Muted>Issue tokens, call the next patient and run the waiting room display.</Muted>
          <Button label="Staff sign in" onPress={() => router.push('/staff')} />
        </Card>
      </ScrollView>
    </Screen>
  );
}

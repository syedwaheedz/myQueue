import React, { useCallback, useState } from 'react';
import { Platform, ScrollView, Text, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { Bi, Button, Card, Field, H1, Muted, Screen, SectionTitle, page } from '../components/ui';
import { backend } from '../lib/backend';
import { parseLink } from '../lib/config';
import { openLink, openToken } from '../lib/nav';
import { myTokens, type MyToken } from '../lib/mine';
import { usePalette } from '../lib/theme';

export default function Home() {
  const p = usePalette();
  const [code, setCode] = useState(backend.mode === 'demo' ? 'demo' : '');
  const [mine, setMine] = useState<MyToken[]>([]);
  const [bad, setBad] = useState(false);
  useFocusEffect(useCallback(() => { myTokens().then(setMine); }, []));

  const go = () => {
    const hit = parseLink(code);
    if (!hit) { setBad(true); return; }
    setBad(false);
    openLink(hit);
  };

  return (
    <Screen>
      <ScrollView contentContainerStyle={[page, { padding: 20, maxWidth: 560 }]}>
        <View style={{ gap: 4 }}>
          <H1>Wait anywhere, not in the line</H1>
          <Muted>Join the queue at a clinic, lab or shop from your phone, and come back when your turn is near.</Muted>
          {backend.mode === 'demo' && <Muted>Demo mode: data stays on this phone. Use the code "demo".</Muted>}
        </View>

        {mine.length > 0 && (
          <Card>
            <SectionTitle>Your tokens today</SectionTitle>
            {mine.map(t => (
              <Button key={`${t.slug}/${t.code}/${t.number}`} kind="primary" label={`Token ${t.number} · ${t.placeName}${t.queueName && t.queueName !== 'General' ? ' · ' + t.queueName : ''}`}
                onPress={() => openToken(t.slug, t.code, t.number)} />
            ))}
          </Card>
        )}

        <Card>
          <Bi en="Join or track a queue" te="క్యూలో చేరండి లేదా చూడండి" size={18} />
          {Platform.OS !== 'web' && <Button kind="primary" label="Scan the QR code" onPress={() => router.push('/scan')} />}
          <Field label="Or type the place code from the poster" value={code} onChangeText={v => { setCode(v); setBad(false); }} autoCapitalize="none" autoCorrect={false} placeholder="sai-clinic" onSubmitEditing={go} />
          {bad && <Text style={{ color: p.warn }}>Please check the code. It looks like sai-clinic.</Text>}
          <Button label="Open" onPress={go} disabled={!code.trim()} />
        </Card>

        <Card>
          <Bi en="I run a clinic, lab or shop" te="నాకు క్లినిక్ / ల్యాబ్ / షాప్ ఉంది" size={18} />
          <Muted>Give tokens, call the next person, print a QR poster and show a waiting room display.</Muted>
          <Button label="Business sign in" onPress={() => router.push('/staff')} />
        </Card>
        <Text accessibilityRole="link" onPress={() => router.push('/privacy')} style={{ color: p.mute, textAlign: 'center', paddingVertical: 8 }}>Privacy</Text>
      </ScrollView>
    </Screen>
  );
}

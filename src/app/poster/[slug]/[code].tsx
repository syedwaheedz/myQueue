import React, { useMemo, useState } from 'react';
import { Platform, ScrollView, Share, Text, View } from 'react-native';
import { Stack, useLocalSearchParams } from 'expo-router';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { Button, Card, Muted, Notice, PlaceHeader, Screen, page } from '../../../components/ui';
import { QrCode } from '../../../components/QrCode';
import { usePlace } from '../../../lib/useQueue';
import { joinLink, queueLink } from '../../../lib/config';
import { posterHtml } from '../../../lib/poster';
import { T } from '../../../lib/i18n';
import { notify } from '../../../lib/confirm';
import { usePalette } from '../../../lib/theme';

/** Prints HTML on the web through a hidden frame, so no pop-up window is needed. */
function printOnWeb(html: string) {
  const frame = document.createElement('iframe');
  frame.style.position = 'fixed'; frame.style.width = '0'; frame.style.height = '0'; frame.style.border = '0';
  frame.srcdoc = html;
  frame.onload = () => {
    // Give the logo a moment to load before printing
    setTimeout(() => { frame.contentWindow?.focus(); frame.contentWindow?.print(); setTimeout(() => frame.remove(), 1000); }, 400);
  };
  document.body.appendChild(frame);
}

export default function Poster() {
  const p = usePalette();
  const { slug, code } = useLocalSearchParams<{ slug: string; code: string }>();
  const { place, queues, error } = usePlace(slug);
  const queue = queues.find(q => q.code === code) ?? null;
  const [busy, setBusy] = useState(false);
  const link = place && queue ? (queue.selfJoin ? joinLink(place.slug, queue.code) : queueLink(place.slug, queue.code)) : '';
  const html = useMemo(() => place && queue ? posterHtml({
    placeName: place.name, queueName: queue.name, address: place.address, logoUrl: place.logoUrl, link, selfJoin: queue.selfJoin,
  }) : '', [place, queue, link]);

  if (error) return <Screen style={{ padding: 20 }}><Notice text={error} /></Screen>;
  if (!place) return <Screen style={{ padding: 20 }}><Muted>Loading…</Muted></Screen>;
  if (!queue) return <Screen style={{ padding: 20 }}><Notice text="This queue was not found." /></Screen>;

  const print = async () => {
    if (Platform.OS === 'web') { printOnWeb(html); return; }
    setBusy(true);
    try { await Print.printAsync({ html }); } catch (e) { notify('Could not print', e instanceof Error ? e.message : 'Please try again.'); }
    setBusy(false);
  };
  const savePdf = async () => {
    setBusy(true);
    try {
      const { uri } = await Print.printToFileAsync({ html, width: 595, height: 842 });
      if (await Sharing.isAvailableAsync()) await Sharing.shareAsync(uri, { mimeType: 'application/pdf', UTI: 'com.adobe.pdf', dialogTitle: 'Poster PDF' });
      else notify('Saved', uri);
    } catch (e) { notify('Could not make the PDF', e instanceof Error ? e.message : 'Please try again.'); }
    setBusy(false);
  };
  const head = queue.selfJoin ? T.scanJoin : T.scan;

  return (
    <Screen>
      <Stack.Screen options={{ title: 'Poster' }} />
      <ScrollView contentContainerStyle={[page, { maxWidth: 520 }]}>
        <Card style={{ alignItems: 'center', borderWidth: 1, borderColor: p.line }}>
          <PlaceHeader name={place.name} logoUrl={place.logoUrl} center />
          {queue.name !== 'General' && (
            <View style={{ backgroundColor: '#0b5d63', borderRadius: 8, paddingVertical: 6, paddingHorizontal: 18 }}>
              <Text style={{ color: '#fff', fontWeight: '800', fontSize: 20, textTransform: 'uppercase' }}>{queue.name}</Text>
            </View>
          )}
          <Text style={{ fontSize: 24, fontWeight: '800', color: p.ink, textAlign: 'center' }}>{head.en}</Text>
          <Text style={{ fontSize: 16, color: p.mute, textAlign: 'center' }}>{head.te}</Text>
          <QrCode value={link} size={240} />
          {place.address ? <Text style={{ color: p.mute, textAlign: 'center' }}>{place.address}</Text> : null}
        </Card>
        <Muted>This preview is smaller than the printed A4 page, which also has three short steps for visitors.</Muted>
        <Button kind="primary" label="Print A4 poster" busy={busy} onPress={print} />
        {Platform.OS !== 'web' && <Button label="Save as PDF" busy={busy} onPress={savePdf} />}
        <Button label="Share the link" onPress={() => Share.share({ message: link })} />
        {!queue.selfJoin && <Muted>Scan to join is off for this queue, so the poster lets people track a token the desk gave them.</Muted>}
      </ScrollView>
    </Screen>
  );
}

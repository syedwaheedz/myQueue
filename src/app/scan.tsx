import React, { useRef } from 'react';
import { StyleSheet, View } from 'react-native';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { router } from 'expo-router';
import { Button, Muted, Screen } from '../components/ui';
import { parsePatientLink } from '../lib/config';

export default function Scan() {
  const [perm, requestPerm] = useCameraPermissions();
  const done = useRef(false);
  if (!perm) return <Screen />;
  if (!perm.granted) {
    return (
      <Screen style={{ padding: 20, gap: 12, justifyContent: 'center' }}>
        <Muted>The camera is used only to read the clinic's QR code.</Muted>
        <Button kind="primary" label="Allow camera" onPress={requestPerm} />
      </Screen>
    );
  }
  return (
    <View style={{ flex: 1, backgroundColor: '#000' }}>
      <CameraView style={StyleSheet.absoluteFill} facing="back" barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
        onBarcodeScanned={({ data }) => {
          if (done.current) return;
          const hit = parsePatientLink(data);
          if (!hit) return;
          done.current = true;
          router.replace({ pathname: '/q/[slug]', params: hit.token ? { slug: hit.slug, t: String(hit.token) } : { slug: hit.slug } });
        }} />
      <View style={{ position: 'absolute', bottom: 40, left: 20, right: 20, backgroundColor: 'rgba(0,0,0,0.6)', borderRadius: 12, padding: 12 }}>
        <Muted style={{ color: '#fff', textAlign: 'center' }}>Point the camera at the QR poster at the clinic.</Muted>
      </View>
    </View>
  );
}

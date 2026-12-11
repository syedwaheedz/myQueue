import React, { useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { Button, Muted, Screen } from '../components/ui';
import { parseLink } from '../lib/config';
import { openLink } from '../lib/nav';

export default function Scan() {
  const [perm, requestPerm] = useCameraPermissions();
  const [wrong, setWrong] = useState(false);
  const done = useRef(false);
  if (!perm) return <Screen />;
  if (!perm.granted) {
    return (
      <Screen style={{ padding: 20, gap: 12, justifyContent: 'center' }}>
        <Muted>The camera is used only to read the queue's QR code. Nothing is recorded.</Muted>
        <Button kind="primary" label="Allow camera" onPress={requestPerm} />
      </Screen>
    );
  }
  return (
    <View style={{ flex: 1, backgroundColor: '#000' }}>
      <CameraView style={StyleSheet.absoluteFill} facing="back" barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
        onBarcodeScanned={({ data }) => {
          if (done.current) return;
          const hit = parseLink(data);
          if (!hit || hit.kind === 'place' && !/\/p\//.test(data)) { setWrong(true); return; }
          done.current = true;
          openLink(hit, true);
        }} />
      <View style={{ position: 'absolute', bottom: 40, left: 20, right: 20, backgroundColor: 'rgba(0,0,0,0.6)', borderRadius: 12, padding: 12 }}>
        <Muted style={{ color: '#fff', textAlign: 'center' }}>
          {wrong ? 'That QR code is not a myQueue code. Look for the "Scan to join the queue" poster.' : 'Point the camera at the "Scan to join the queue" poster.'}
        </Muted>
      </View>
    </View>
  );
}

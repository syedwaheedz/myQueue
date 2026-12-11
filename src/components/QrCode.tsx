import React, { useMemo } from 'react';
import { View } from 'react-native';
import Svg, { Path, Rect } from 'react-native-svg';
import qrcode from 'qrcode-generator';

/** Draws a QR code for `value` as an SVG (works on Android, iOS and web). */
export function QrCode({ value, size = 220 }: { value: string; size?: number }) {
  const { path, n } = useMemo(() => {
    const q = qrcode(0, 'M');
    q.addData(value);
    q.make();
    const count = q.getModuleCount();
    let d = '';
    for (let r = 0; r < count; r++) for (let c = 0; c < count; c++) if (q.isDark(r, c)) d += `M${c + 2} ${r + 2}h1v1h-1z`;
    return { path: d, n: count + 4 };
  }, [value]);
  return (
    <View style={{ backgroundColor: '#fff', padding: 6, borderRadius: 12 }} accessible accessibilityLabel="QR code for the live token page">
      <Svg width={size} height={size} viewBox={`0 0 ${n} ${n}`}>
        <Rect x={0} y={0} width={n} height={n} fill="#fff" />
        <Path d={path} fill="#000" />
      </Svg>
    </View>
  );
}

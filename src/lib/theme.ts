import { useColorScheme } from 'react-native';

const light = { bg: '#ffffff', panel: '#f2f4f5', ink: '#15181b', mute: '#5b646b', line: '#dde2e5', act: '#0b5d63', actInk: '#ffffff', warn: '#9a5b00', warnBg: '#fff4e0' };
const dark = { bg: '#101315', panel: '#1a1e21', ink: '#eef1f3', mute: '#9aa4ab', line: '#2a3034', act: '#3fb5bd', actInk: '#062a2d', warn: '#ffb347', warnBg: '#2b2112' };
export const LED = { bg: '#121416', red: '#ff2a1a', label: '#c9cfd3', soft: '#ffb3aa' };
export type Palette = typeof light;

export function usePalette(): Palette {
  return useColorScheme() === 'dark' ? dark : light;
}

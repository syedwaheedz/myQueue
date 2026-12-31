import { useColorScheme } from 'react-native';

// One accent (teal) for actions and "your" things; red is kept only for the live "now serving" number and "go in now".
// Glass layers sit on a softly lit background (see Ambient in components/ui).
const light = {
  bg: '#f3f6f7', panel: '#e8eef0', ink: '#15181b', mute: '#5b646b', line: '#d5dde0', act: '#0b5d63', actInk: '#ffffff', warn: '#9a5b00', warnBg: '#fff4e0',
  glass: 'rgba(255,255,255,0.62)', glassEdge: 'rgba(255,255,255,0.9)', glassShadow: '0px 8px 24px rgba(16,40,44,0.10)',
  glowA: '#3fb5bd', glowB: '#ffb27a', glowStrength: 0.38,
};
const dark = {
  bg: '#0c0f11', panel: '#1a1e21', ink: '#eef1f3', mute: '#9aa4ab', line: '#2a3034', act: '#3fb5bd', actInk: '#062a2d', warn: '#ffb347', warnBg: '#2b2112',
  glass: 'rgba(255,255,255,0.06)', glassEdge: 'rgba(255,255,255,0.12)', glassShadow: '0px 8px 32px rgba(0,0,0,0.45)',
  glowA: '#1d8f97', glowB: '#b4532a', glowStrength: 0.42,
};
export const LED = { bg: '#121416', red: '#ff2a1a', label: '#c9cfd3', soft: '#ffb3aa' };
export type Palette = typeof light;

export function usePalette(): Palette {
  return useColorScheme() === 'dark' ? dark : light;
}

/** 8-point grid: every gap and padding is one of these. */
export const space = { xs: 4, s: 8, m: 16, l: 24, xl: 32, xxl: 48 } as const;

/** Only four text sizes. Hierarchy comes from size, weight and colour, not from more sizes. */
export const font = { small: 13, body: 16, title: 24, hero: 48 } as const;

/** Screens wider than this put the hero beside the details instead of shrinking everything. */
export const WIDE = 760;

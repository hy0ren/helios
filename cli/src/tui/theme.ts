// The app's tokens (spec §5.10). Ink/chalk downsample 24-bit to 256 colors itself.
const deck = { ember: '#FF8A1F', flare: '#FFB15C', arc: '#2F71E4', ink: '#F5F7FA', ink2: '#A0AAB8', tick: '#3F4A5E', go: '#3DDC97', stop: '#FF5C5C' };
const apollo = { ember: '#E58A1E', flare: '#A85908', arc: '#2F71E4', ink: '#0E1624', ink2: '#5A687D', tick: '#9BA8BC', go: '#13895A', stop: '#C93434' };
export type Palette = typeof deck;
export interface Theme { plain: boolean; motion: boolean; color: Palette | null }

// COLORFGBG is "fg;bg"; a background of 7 or 15 means a light terminal.
export function isLight(env: NodeJS.ProcessEnv): boolean {
  const bg = Number(env.COLORFGBG?.split(';').at(-1));
  return bg === 7 || bg === 15;
}
export function createTheme(args: string[], env: NodeJS.ProcessEnv = process.env): Theme {
  const plain = args.includes('--plain') || env.NO_COLOR !== undefined;
  const light = args.includes('--theme') ? args[args.indexOf('--theme') + 1] === 'apollo' : isLight(env);
  return { plain, motion: !plain && env.HELIOS_REDUCED_MOTION !== '1', color: plain ? null : light ? apollo : deck };
}
export const tint = (theme: Theme, token: keyof Palette): string | undefined => theme.color?.[token];

// The core: one full braille cell, the orb in a terminal. It breathes ember while thinking (bright and
// dim, about once a second), holds steady arc while a tool runs, steady ember while it waits on Daniel,
// and rests in tick when idle.
export const CORE_GLYPH = '⣿';
export type CoreState = 'thinking' | 'running' | 'waiting' | 'idle';
export interface Core { color: string | undefined; dim: boolean }
export function core(theme: Theme, state: CoreState, frame: number): Core {
  if (state === 'running') return { color: tint(theme, 'arc'), dim: false };
  // Waiting on Daniel: ember, held still, like the card that asks.
  if (state === 'waiting') return { color: tint(theme, 'ember'), dim: false };
  if (state === 'thinking') return { color: tint(theme, 'ember'), dim: theme.motion && frame % 2 === 1 };
  return { color: tint(theme, 'tick'), dim: false };
}
export const GUTTER = 7;
// HELIOS in large shadowed block letters, for the first screen.
export const WORDMARK = [
  '██╗  ██╗███████╗██╗     ██╗ ██████╗ ███████╗',
  '██║  ██║██╔════╝██║     ██║██╔═══██╗██╔════╝',
  '███████║█████╗  ██║     ██║██║   ██║███████╗',
  '██╔══██║██╔══╝  ██║     ██║██║   ██║╚════██║',
  '██║  ██║███████╗███████╗██║╚██████╔╝███████║',
  '╚═╝  ╚═╝╚══════╝╚══════╝╚═╝ ╚═════╝ ╚══════╝',
];
export const WORDMARK_WIDTH = WORDMARK[0].length;
// Ember into flare across the letters; t runs 0 to 1.
export function glow(theme: Theme, t: number): string | undefined {
  if (!theme.color) return undefined;
  const channels = (hex: string) => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16)), a = channels(theme.color.ember), b = channels(theme.color.flare);
  return '#' + a.map((v, i) => Math.round(v + (b[i] - v) * t).toString(16).padStart(2, '0')).join('');
}
export const MODES = ['default', 'acceptEdits', 'plan', 'review', 'auto', 'turbo'] as const;
export const modeLabel = {
  default: 'edits ask first',
  acceptEdits: 'edits allowed',
  plan: 'read only',
  review: 'request review',
  auto: 'auto',
  turbo: 'turbo',
} as const;
export function gauge(percent: number | null): string {
  if (percent === null) return '—';
  const full = Math.round(Math.max(0, Math.min(100, percent)) / 12.5);
  return '▮'.repeat(full) + '▯'.repeat(8 - full) + ` ${Math.round(percent)}%`;
}

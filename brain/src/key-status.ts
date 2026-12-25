import type { Secrets } from './secrets.ts';

// The keys Helios knows how to use, by their .env line name. Settings shows set or not set; values never leave the brain.
const KNOWN: readonly [name: string, area: string, what: string][] = [
  ['FREELLMAPI_API_KEY', 'Free models', 'FreeLLMAPI, the free-model router on this Mac'],
  ['GROQ_API_KEY', 'Free models', 'Groq, a free backup model'],
  ['AXFORGE_API_KEY', 'Free models', 'AxForge, a free backup model'],
  ['GEMINI_API_KEY', 'Free models', 'Gemini, a free backup model'],
  ['OPENROUTER_API_KEY', 'Free models', 'OpenRouter, a free backup model'],
  ['GOOGLE_CLIENT', 'Accounts', 'Google sign-in for Gmail and Calendar'],
  ['GOOGLE_REFRESH', 'Accounts', 'Google access, kept after you connect'],
  ['GITHUB', 'Accounts', 'GitHub for projects'],
  ['GITHUB_REVIEW', 'Accounts', 'GitHub for code reviews'],
  ['GITHUB_PUSH', 'Accounts', 'GitHub for publishing repositories, pushing branches, and merging pull requests'],
  ['PLAID_CLIENT', 'Accounts', 'Plaid, read-only bank balances'],
  ['GARMIN', 'Accounts', 'Garmin health data'],
  ['STRAVA_CLIENT', 'Accounts', 'Strava app'],
  ['STRAVA_TOKENS', 'Accounts', 'Strava access, kept after you connect'],
  ['ETSY_CLIENT', 'Accounts', 'Etsy app'],
  ['ETSY_TOKENS', 'Accounts', 'Etsy access, kept after you connect'],
  ['USEAPI_TOKEN', 'Accounts', 'useapi.net, the third-party service that reaches your Muse'],
  ['MUSE_EMAIL', 'Accounts', 'Which Muse account useapi.net uses'],
  ['DOT_SLACK_TOKEN', 'Accounts', 'Slack, to message your Dot'],
  ['DOT_SLACK_USER', 'Accounts', 'Dot’s member ID in Slack'],
  ['DOT_SLACK_CHANNEL', 'Accounts', 'The Slack channel for Dot, if not a direct message'],
  ['FRED_API_KEY', 'Data', 'FRED economic data for Markets'],
  ['EIA_API_KEY', 'Data', 'EIA energy data for Markets'],
  ['OPENWEATHER_API_KEY', 'Data', 'OpenWeather forecasts'],
  ['VAPID', 'This Mac', 'Phone notifications'],
  ['RESTIC_REPO', 'Backups', 'Where backups go'],
  ['RESTIC_PASSWORD', 'Backups', 'Backup encryption'],
  ['B2_ACCOUNT_ID', 'Backups', 'Backblaze B2 account'],
  ['B2_ACCOUNT_KEY', 'Backups', 'Backblaze B2 access'],
];

export async function keyStatus(secrets: Pick<Secrets, 'names'>) {
  const have = new Set(await secrets.names?.() ?? []);
  return {
    keys: KNOWN.map(([name, area, what]) => ({ name, area, what, set: have.has(name) })),
    other: [...have].filter(n => !KNOWN.some(([k]) => k === n)).sort(),   // a linked bank's PLAID_<item>, an MCP server's key, Daniel's own
  };
}

import type { Secrets } from './secrets.ts';

export interface FreeProvider { name: string; base: string; model: string; account: string }   // account: its key's line in the repo's .env
export interface FreeEndpoint extends FreeProvider { key: string; signal: AbortSignal }   // signal: aborts this attempt when it is too slow to start
// ponytail: a constant; moves to System/Models.md if Daniel edits it often.
// FreeLLMAPI (github.com/tashfeenahmed/freellmapi, Daniel's call Nov 19): a router on this Mac that holds the provider keys and
// rotates across them; Helios keeps only its unified key. The macOS app serves on 31415, Docker on 3001 (both bound to 127.0.0.1);
// whichever isn't running fails fast and is skipped for a minute. The direct providers below are the backup if it's down.
export const FREE_PROVIDERS: readonly FreeProvider[] = [
  { name: 'FreeLLMAPI', base: 'http://127.0.0.1:31415/v1', model: 'auto', account: 'FREELLMAPI_API_KEY' },
  { name: 'FreeLLMAPI (Docker)', base: 'http://127.0.0.1:3001/v1', model: 'auto', account: 'FREELLMAPI_API_KEY' },
  { name: 'Groq', base: 'https://api.groq.com/openai/v1', model: 'openai/gpt-oss-120b', account: 'GROQ_API_KEY' },
  { name: 'AxForge', base: 'https://api.axforge.ai/v1', model: 'qwen3.8-27b', account: 'AXFORGE_API_KEY' },
  { name: 'Gemini', base: 'https://generativelanguage.googleapis.com/v1beta/openai', model: 'gemini-3.5-flash-lite', account: 'GEMINI_API_KEY' },
  { name: 'OpenRouter', base: 'https://openrouter.ai/api/v1', model: 'openrouter/free', account: 'OPENROUTER_API_KEY' },
];
// A keyed request's credentials; `via` hears which model a router (FreeLLMAPI's X-Routed-Via) actually used.
export interface FreeAuth { model: string; key: string; via?: (model: string) => void }
// Provider text headed for the UI and the vault: a plain model id or nothing.
export const routedVia = (h: Headers) => { const v = (h.get('x-routed-via') ?? '').trim(); return /^[\w.:/@+-]{1,100}$/.test(v) ? v : ''; };
export const FREE_NONE = 'Free has no provider available. Add a key or wait for limits to reset.';
export interface Free { stream<T, R>(attempt: (e: FreeEndpoint) => AsyncGenerator<T, R>, picked?: (name: string) => void | Promise<void>): AsyncGenerator<T, R> }

// 413 is this prompt being over a provider's per-request size (Groq's free tier: about 8k tokens), not the provider being down: skip it for this request only.
const wait = (e: unknown) => { const s = Number((e as { retryAfter?: string | null })?.retryAfter); return (s > 0 ? Math.min(s, 86_400) : 60) * 1000; };

// A provider that hasn't sent a first token (reply or reasoning) by then is stuck in a queue: skip it for STUCK_MS and try the next.
// A queue rarely clears in a minute, so a shorter skip made every other turn wait out the same stuck provider again.
export const FIRST_TOKEN_MS = 15_000, STUCK_MS = 10 * 60_000;

export function createFree(o: { secrets: Pick<Secrets, 'get'>; providers?: readonly FreeProvider[]; now?: () => number; firstTokenMs?: number }): Free {
  const providers = o.providers ?? FREE_PROVIDERS, now = o.now ?? Date.now, limited = new Map<string, number>(), firstMs = o.firstTokenMs ?? FIRST_TOKEN_MS;
  return {
    async *stream<T, R>(attempt: (e: FreeEndpoint) => AsyncGenerator<T, R>, picked?: (name: string) => void | Promise<void>): AsyncGenerator<T, R> {
      for (const p of providers) {
        if ((limited.get(p.name) ?? 0) > now()) continue;
        const key = await o.secrets.get(p.account).catch(() => null); if (!key) continue;
        const slow = new AbortController(), timer = setTimeout(() => slow.abort(), firstMs);
        const it = attempt({ ...p, key, signal: slow.signal }); let first;
        try { first = await it.next(); }
        catch (e) { if (!slow.signal.aborted && (e as Error)?.name === 'AbortError') throw e; if ((e as { status?: number })?.status === 413) continue; limited.set(p.name, now() + (slow.signal.aborted ? STUCK_MS : wait(e))); continue; }
        finally { clearTimeout(timer); }
        await picked?.(p.name);
        if (first.done) return first.value;
        yield first.value;
        return yield* it;
      }
      throw new Error(FREE_NONE);
    },
  };
}

const BACKOFF_MS = 60_000;

// Fresh enough: the kept value. Otherwise fetch once however many ask, and fall back to the last good value.
// After a failure nothing is fetched for a minute: more requests only extend a Yahoo block.
export function createMemo(now: () => number) {
  const kept = new Map<string, { at: number; value: unknown }>(), pending = new Map<string, Promise<unknown>>(), failed = new Map<string, { at: number; error: unknown }>();
  function memo<T>(key: string, ttl: number | ((value: T) => number), load: () => Promise<T>): Promise<T> {
    const hit = kept.get(key);
    if (hit && now() - hit.at < (typeof ttl === 'function' ? ttl(hit.value as T) : ttl)) return Promise.resolve(hit.value as T);
    const running = pending.get(key); if (running) return running as Promise<T>;
    const miss = failed.get(key);
    if (miss && now() - miss.at < BACKOFF_MS) return hit ? Promise.resolve(hit.value as T) : Promise.reject(miss.error);
    const work = load().then(value => { kept.set(key, { at: now(), value }); failed.delete(key); return value; }, e => { failed.set(key, { at: now(), error: e }); if (hit) return hit.value as T; throw e; }).finally(() => pending.delete(key));
    pending.set(key, work); return work;
  }
  return { memo, kept };
}

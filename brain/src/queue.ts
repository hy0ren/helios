// Runs one job at a time, in order. A failed job rejects for its caller and never blocks the next.
export function createQueue() {
  let chain: Promise<unknown> = Promise.resolve();
  return <T>(fn: () => Promise<T>): Promise<T> => { const p = chain.then(fn); chain = p.catch(() => {}); return p; };
}

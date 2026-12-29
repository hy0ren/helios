// A response body up to `limit` bytes; past that the download is cancelled and `error` is thrown.
export async function readBounded(body: ReadableStream<Uint8Array>, limit: number, error: () => Error): Promise<Buffer> {
  const chunks: Uint8Array[] = []; let size = 0;
  for await (const chunk of body) { size += chunk.length; if (size > limit) throw error(); chunks.push(chunk); }
  return Buffer.concat(chunks);
}

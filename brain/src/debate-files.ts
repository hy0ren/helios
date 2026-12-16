import { spawn } from 'node:child_process';

export async function documentFile(format: 'pdf' | 'docx', text: string) {
  const child = format === 'pdf'
    ? spawn('/usr/sbin/cupsfilter', ['-i', 'text/plain', '-m', 'application/pdf', '-'], { timeout: 30000 })
    : spawn('/usr/bin/textutil', ['-convert', 'docx', '-format', 'txt', '-encoding', 'UTF-8', '-stdin', '-stdout'], { timeout: 30000 });
  const chunks: Buffer[] = [];
  child.stdout.on('data', chunk => chunks.push(chunk));
  child.stderr.resume();
  child.stdin.on('error', () => child.kill());
  const result = new Promise<Buffer>((resolve, reject) => {
    child.once('error', reject);
    child.once('close', code => code === 0 && chunks.length ? resolve(Buffer.concat(chunks)) : reject(new Error('Conversion failed')));
  });
  child.stdin.end(text);
  return result;
}

export async function createDeck(content: string, token: string, signal: AbortSignal, send = fetch) {
  signal.throwIfAborted();
  const slides = content.trim().split(/^#\s+/m).slice(1).map(section => {
    const [title, ...lines] = section.trim().split('\n');
    return { title, body: lines.join('\n').trim() };
  });
  if (!content.startsWith('# ') || !slides.length || slides.some(s => !s.title.trim())) throw new Error('Invalid deck');
  const requests: object[] = [];
  for (const [i, slide] of slides.entries()) {
    const title = 'title_' + i, body = 'content_' + i;
    requests.push({ createSlide: {
      objectId: 'slide_' + i, slideLayoutReference: { predefinedLayout: 'TITLE_AND_BODY' },
      placeholderIdMappings: [
        { layoutPlaceholder: { type: 'TITLE', index: 0 }, objectId: title },
        { layoutPlaceholder: { type: 'BODY', index: 0 }, objectId: body }
      ]
    } });
    requests.push({ insertText: { objectId: title, text: slide.title } });
    if (slide.body) requests.push({ insertText: { objectId: body, text: slide.body } });
  }
  async function post(path: string, body: object) {
    const r = await send('https://slides.googleapis.com/v1/presentations' + path, {
      method:'POST', headers:{authorization:'Bearer ' + token,'content-type':'application/json'},
      body:JSON.stringify(body), signal, redirect:'error'
    });
    if (!r.ok) throw new Error('Slides unavailable');
    return r.json();
  }
  const { presentationId } = await post('', {title:slides[0].title.slice(0,150)});
  if (typeof presentationId !== 'string' || !/^[\w-]+$/.test(presentationId)) throw new Error('Invalid presentation');
  const url = 'https://docs.google.com/presentation/d/' + presentationId + '/edit';
  try { await post('/' + presentationId + ':batchUpdate', {requests}); }
  catch { return '[Deck created](' + url + '), but slide content could not be added. Check the deck before retrying.'; }
  return '[Open Google Slides](' + url + ')';
}

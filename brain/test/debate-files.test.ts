import { test } from 'node:test';
import assert from 'node:assert/strict';
import { documentFile, createDeck } from '../src/debate-files.ts';

test('reviewed content converts to a PDF and Word document', {skip:process.platform!=='darwin'}, async () => {
  for (const format of ['pdf','docx'] as const) {
    const bytes = await documentFile(format, 'First line\n\nSecond line');
    assert.ok(bytes.length > 500);
    assert.ok(bytes.toString('ascii',0,5).startsWith(format === 'pdf' ? '%PDF-' : 'PK'));
  }
});
test('Slides creates one private presentation and fills the title and body of each slide', async () => {
  const calls: any[] = [];
  const send: typeof fetch = async (url,opts) => {
    calls.push({url, body: JSON.parse(String(opts!.body))});
    return Response.json({presentationId:'test_id'});
  };
  const link = await createDeck('# Opening\nStart here\n# Closing\nNext steps','test',new AbortController().signal,send);
  assert.equal(calls.length,2);
  assert.equal(calls[0].body.title,'Opening');
  assert.match(calls[1].url,/test_id:batchUpdate$/);
  assert.equal(calls[1].body.requests.length,6);
  assert.equal(calls[1].body.requests[5].insertText.text,'Next steps');
  assert.match(link,/presentation\/d\/test_id/);
  await assert.rejects(createDeck('no headings','test',new AbortController().signal,send));
  assert.equal(calls.length,2);
});

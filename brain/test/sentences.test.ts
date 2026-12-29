import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SentenceSplitter } from '../src/voice/sentences.ts';

function split(text: string, size = 3) {
  const splitter = new SentenceSplitter();
  const result: string[] = [];
  for (let i = 0; i < text.length; i += size) result.push(...splitter.push(text.slice(i, i + size)));
  return [...result, ...splitter.flush()];
}

test('streams sentences without splitting names, times, decimals or abbreviations', () => {
  assert.deepEqual(split('Hi. Dr. Reyes is at 10:00 in Lab 214. Ready?'), ['Hi.', 'Dr. Reyes is at 10:00 in Lab 214.', 'Ready?']);
  for (let size = 1; size < 30; size++) {
    assert.deepEqual(split('Dr. Reyes arrives at 9:41 a.m. with 3.81 liters, e.g. water. Ready?!', size),
      ['Dr. Reyes arrives at 9:41 a.m. with 3.81 liters, e.g. water.', 'Ready?!']);
  }
});

test('flush emits a trailing fragment once and permits reuse', () => {
  const splitter = new SentenceSplitter();
  assert.deepEqual(splitter.push('A trailing fragment'), []);
  assert.deepEqual(splitter.flush(), ['A trailing fragment']);
  assert.deepEqual(splitter.flush(), []);
  assert.deepEqual(splitter.push('Hello. Next'), ['Hello.']);
  assert.deepEqual(splitter.flush(), ['Next']);
});

test('markdown is safe across every chunk size', () => {
  const text = '**See** [the guide](https://example.com/a_(b)).\n- First item\n2. Second item\n```js\nsecret(); https://private.example\n```\nDone.';
  for (let size = 1; size <= text.length; size++) {
    assert.deepEqual(split(text, size), ['See the guide.', 'First item.', 'Second item.', 'I put the code in the chat.', 'Done.']);
  }
});

test('raw URLs and inline or unclosed code never become speech', () => {
  for (let size = 1; size < 20; size++) {
    assert.deepEqual(split('Visit https://secret.example/path now. Use `secret()` here.\n```js\nprivate', size),
      ['Visit now.', 'Use here.', 'I put the code in the chat.']);
  }
});

test('unclosed markdown and huge code or destinations stay bounded and private', () => {
  assert.deepEqual(split('[guide](https://secret.example/' + 'x'.repeat(20000)), ['guide']);
  assert.deepEqual(split('```\n' + 'x'.repeat(20000)), ['I put the code in the chat.']);
});

test('tilde fences and parenthesized ordered lists are transformed', () => {
  assert.deepEqual(split('1) Item\n~~~js\nprivate()\n~~~\nDone.'), ['Item.', 'I put the code in the chat.', 'Done.']);
});

test('fence markers inside code strings cannot expose code', () => {
  const text = '```js\nconst marker = "```";\nsecret();\n```\nDone.';
  for (let size = 1; size < 20; size++) assert.deepEqual(split(text, size), ['I put the code in the chat.', 'Done.']);
});

test('Markdown autolinks never speak their destination', () => {
  for (let size = 1; size < 20; size++) assert.deepEqual(split('Visit <https://secret.example/path> now.', size), ['Visit now.']);
});

test('empty fenced blocks preserve following prose', () => {
  for (let size = 1; size < 15; size++) assert.deepEqual(split('```\n```\nDone.', size), ['I put the code in the chat.', 'Done.']);
});

test('inline code closes only at a matching delimiter, and CRLF closes fences', () => {
  for (let size = 1; size < 15; size++) {
    assert.deepEqual(split('Use ``one ``` two`` here.\r\n```js\r\nexample();\r\n```\r\nDone.', size),
      ['Use here.', 'I put the code in the chat.', 'Done.']);
  }
});

test('escaped parentheses stay inside a link destination', () => {
  for (let size = 1; size < 15; size++) {
    assert.deepEqual(split('Read [the guide](https://example.test/a\\)path) today.', size), ['Read the guide today.']);
  }
});

test('long prose streams bounded fragments without losing words or splitting an abbreviation', () => {
  const prose = 'word '.repeat(1637) + 'Dr. Reyes arrives at 9:41 a.m. with ' + 'more words '.repeat(500) + 'news.';
  for (const size of [1, 17, prose.length]) {
    const spoken = split(prose, size);
    assert.ok(spoken.length > 1);
    assert.ok(spoken.every(fragment => fragment.length <= 8192));
    assert.ok(spoken.some(fragment => fragment.includes('Dr. Reyes')));
    assert.equal(spoken.join(' '), prose);
  }
  assert.deepEqual(split('Before ' + 'x'.repeat(20000) + ' after.'), ['Before after.']);
});

test('citation numbers are not spoken, and leave no space before punctuation', () => {
  const cases: [string, string[]][] = [
    ['Atlas Knit [2]. It ships Friday [1][3].', ['Atlas Knit.', 'It ships Friday.']],
    ['It ships [1, 3] on Friday [2-4], or later [1–2].', ['It ships on Friday, or later.']],
    ['**Atlas Knit [2]**. Done [1]', ['Atlas Knit.', 'Done']],
    ['- First [1]\n- Second [2]\n', ['First.', 'Second.']],
    ['See [2026](https://example.com) and [2nd](u) [1].', ['See 2026 and 2nd.']],
    ['Knit [1]`x` then [2 or 3] and [ ] and [12', ['Knit then 2 or 3 and and 12']],
  ];
  for (const [text, spoken] of cases) for (let size = 1; size <= text.length; size++) assert.deepEqual(split(text, size), spoken, `${text} by ${size}`);
});

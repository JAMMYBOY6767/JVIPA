import assert from 'node:assert/strict';
import { test } from 'node:test';

import { parseMarkdown, spans } from '../src/core/markdown.ts';

test('a MENTOR lesson reads as headings, paragraphs, lists and code', () => {
  const b = parseMarkdown([
    '# Ownership', '', 'Every value has **one** owner,', 'and `drop` runs at the end.', '',
    '- first', '  - nested', '1. step one', '', '```rust', 'let s = String::new();', '```', '> remember this', '---',
  ].join('\n'));
  assert.deepEqual(b.map((x) => x.kind), ['heading', 'para', 'item', 'item', 'item', 'code', 'quote', 'rule']);
  assert.deepEqual(b[1], { kind: 'para', spans: [{ text: 'Every value has ' }, { text: 'one', bold: true }, { text: ' owner, and ' }, { text: 'drop', code: true }, { text: ' runs at the end.' }] });
  assert.equal((b[3] as { depth: number }).depth, 1);
  assert.deepEqual(b[4], { kind: 'item', ordered: true, n: 1, depth: 0, spans: [{ text: 'step one' }] });
  assert.deepEqual(b[5], { kind: 'code', lang: 'rust', text: 'let s = String::new();' });
});

test('links open only when they are web links', () => {
  const s = spans('see [docs](https://docs.rs) or [x](javascript:alert(1))');
  assert.deepEqual(s.slice(0, 2), [{ text: 'see ' }, { text: 'docs', href: 'https://docs.rs' }]);
  assert.deepEqual(s.filter((x) => x.href).map((x) => x.href), ['https://docs.rs'], 'the script link is only text');
});

test('an unclosed code block still shows its code', () => {
  assert.deepEqual(parseMarkdown('```\nprint(1)'), [{ kind: 'code', lang: '', text: 'print(1)' }]);
});

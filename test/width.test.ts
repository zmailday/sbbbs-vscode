import assert from 'node:assert/strict';
import test from 'node:test';
import { parseInputChunk } from '../src/tui/input';
import {
  padEndWidth,
  stringWidth,
  truncateWidth,
  wrapText,
} from '../src/tui/width';

test('stringWidth handles ASCII, CJK fullwidth, and ANSI color sequences accurately', () => {
  assert.equal(stringWidth('hello'), 5);
  assert.equal(stringWidth('烧饼论坛'), 8);
  assert.equal(stringWidth('烧饼123'), 7);
  assert.equal(stringWidth('\x1b[36m烧饼\x1b[0m'), 4);
});

test('truncateWidth and padEndWidth never overflow target display columns', () => {
  const t = truncateWidth('烧饼论坛超长标题测试', 10);
  assert.ok(stringWidth(t) <= 10);
  assert.ok(t.endsWith('…'));

  const p = padEndWidth('烧饼', 8);
  assert.equal(stringWidth(p), 8);
  assert.equal(p, '烧饼    ');
});

test('wrapText wraps mixed CJK and ASCII lines cleanly', () => {
  const lines = wrapText('烧饼论坛测试一行很长的中文标题ABCDE', 10);
  assert.ok(lines.length >= 3);
  for (const line of lines) {
    assert.ok(stringWidth(line) <= 10, `Line too wide: "${line}"`);
  }
});

test('parseInputChunk decodes arrows, Ctrl combos, Escape, Enter, and UTF-8 Chinese input', () => {
  const keys = parseInputChunk(Buffer.from('\x1b[A\x1b[B\x04\r烧饼', 'utf8'));
  assert.deepEqual(
    keys.map((k) => ({ name: k.name, ctrl: k.ctrl, char: k.char })),
    [
      { name: 'up', ctrl: false, char: '' },
      { name: 'down', ctrl: false, char: '' },
      { name: 'd', ctrl: true, char: '' },
      { name: 'enter', ctrl: false, char: '\n' },
      { name: '烧', ctrl: false, char: '烧' },
      { name: '饼', ctrl: false, char: '饼' },
    ]
  );
});

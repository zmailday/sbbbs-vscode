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

test('parseInputChunk decodes arrows, paging, Ctrl+Enter variants, pasted newlines, and UTF-8', () => {
  const keys = parseInputChunk(
    Buffer.from('\x1b[A\x1b[B\x1b[5~\x1b[6~\x04\r烧饼', 'utf8')
  );
  assert.deepEqual(
    keys.map((k) => ({ name: k.name, ctrl: k.ctrl, char: k.char })),
    [
      { name: 'up', ctrl: false, char: '' },
      { name: 'down', ctrl: false, char: '' },
      { name: 'pageup', ctrl: false, char: '' },
      { name: 'pagedown', ctrl: false, char: '' },
      { name: 'd', ctrl: true, char: '' },
      { name: 'enter', ctrl: false, char: '\n' },
      { name: '烧', ctrl: false, char: '烧' },
      { name: '饼', ctrl: false, char: '饼' },
    ]
  );

  // Ctrl+Enter via Windows ConPTY standalone LF, CSI u, and xterm modifyOtherKeys
  for (const seq of ['\n', '\x1b[13;5u', '\x1b[27;5;13~']) {
    const evs = parseInputChunk(Buffer.from(seq, 'utf8'));
    assert.equal(evs.length, 1);
    assert.equal(evs[0].name, 'enter');
    assert.equal(evs[0].ctrl, true);
  }

  // Pasted multi-line text must decode newlines as plain Enter (not Ctrl+Enter!)
  const pasted = parseInputChunk(Buffer.from('第一行\r\n第二行\n第三行', 'utf8'));
  const enters = pasted.filter((k) => k.name === 'enter');
  assert.equal(enters.length, 2);
  assert.ok(enters.every((k) => k.ctrl === false));
});

/**
 * Display-width utilities with proper CJK / East Asian Fullwidth & Emoji handling
 * so terminal borders, truncation, and line wrapping stay aligned on Windows ConPTY,
 * macOS Terminal, and Linux terminals.
 */

// Strip ANSI CSI escape sequences for width calculations.
const ANSI_RE = /\x1b\[[0-9;?]*[A-Za-z]/g;

export function stripAnsi(str: string): string {
  return str.replace(ANSI_RE, '');
}

export function isFullWidthCodePoint(cp: number): boolean {
  if (cp < 0x1100) {
    return false;
  }
  return (
    // Hangul Jamo
    (cp >= 0x1100 && cp <= 0x115f) ||
    cp === 0x2329 ||
    cp === 0x232a ||
    // CJK Radicals, Ideographic, Hiragana, Katakana, Bopomofo, Hangul, CJK Unified
    (cp >= 0x2e80 && cp <= 0x303e) ||
    (cp >= 0x3040 && cp <= 0xa4cf) ||
    (cp >= 0xa960 && cp <= 0xa97f) ||
    (cp >= 0xac00 && cp <= 0xd7a3) ||
    (cp >= 0xf900 && cp <= 0xfaff) ||
    (cp >= 0xfe10 && cp <= 0xfe19) ||
    (cp >= 0xfe30 && cp <= 0xfe6f) ||
    (cp >= 0xff01 && cp <= 0xff60) ||
    (cp >= 0xffe0 && cp <= 0xffe6) ||
    // Emoji & CJK Extensions
    (cp >= 0x1f300 && cp <= 0x1faff) ||
    (cp >= 0x20000 && cp <= 0x3fffd)
  );
}

export function isZeroWidthCodePoint(cp: number): boolean {
  return (
    cp === 0 ||
    cp < 0x20 ||
    (cp >= 0x7f && cp < 0xa0) ||
    // Combining diacritical marks
    (cp >= 0x0300 && cp <= 0x036f) ||
    (cp >= 0x1ab0 && cp <= 0x1aff) ||
    (cp >= 0x1dc0 && cp <= 0x1dff) ||
    (cp >= 0x20d0 && cp <= 0x20ff) ||
    (cp >= 0xfe00 && cp <= 0xfe0f) || // Variation selectors
    (cp >= 0xfe20 && cp <= 0xfe2f) ||
    cp === 0x200b || // ZWSP
    cp === 0x200c || // ZWNJ
    cp === 0x200d || // ZWJ
    cp === 0xfeff
  );
}

export function charWidth(cp: number): number {
  if (isZeroWidthCodePoint(cp)) {
    return 0;
  }
  return isFullWidthCodePoint(cp) ? 2 : 1;
}

export function stringWidth(str: string): number {
  const plain = stripAnsi(str);
  let width = 0;
  for (const ch of plain) {
    const cp = ch.codePointAt(0);
    if (cp !== undefined) {
      width += charWidth(cp);
    }
  }
  return width;
}

export function truncateWidth(
  str: string,
  maxCols: number,
  ellipsis = '…'
): string {
  if (maxCols <= 0) {
    return '';
  }
  const plain = stripAnsi(str).replace(/\r?\n/g, ' ');
  if (stringWidth(plain) <= maxCols) {
    return plain;
  }

  const ellipsisWidth = stringWidth(ellipsis);
  const limit = Math.max(0, maxCols - ellipsisWidth);
  let out = '';
  let used = 0;
  for (const ch of plain) {
    const cp = ch.codePointAt(0);
    const w = cp !== undefined ? charWidth(cp) : 1;
    if (used + w > limit) {
      break;
    }
    out += ch;
    used += w;
  }
  return out + ellipsis;
}

export function padEndWidth(str: string, targetCols: number): string {
  const w = stringWidth(str);
  if (w >= targetCols) {
    return str;
  }
  return str + ' '.repeat(targetCols - w);
}

export function wrapText(text: string, maxCols: number): string[] {
  const cols = Math.max(10, maxCols);
  const result: string[] = [];

  for (const rawLine of text.replace(/\r\n?/g, '\n').split('\n')) {
    if (rawLine === '') {
      result.push('');
      continue;
    }
    let current = '';
    let used = 0;
    for (const ch of rawLine) {
      const expanded = ch === '\t' ? '  ' : ch;
      for (const c of expanded) {
        const cp = c.codePointAt(0);
        const w = cp !== undefined ? charWidth(cp) : 1;
        if (used + w > cols && current.length > 0) {
          result.push(current);
          current = c;
          used = w;
        } else {
          current += c;
          used += w;
        }
      }
    }
    result.push(current);
  }

  return result;
}

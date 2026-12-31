export interface KeyEvent {
  name: string;
  char: string;
  ctrl: boolean;
  shift: boolean;
  meta: boolean;
  raw: string;
}

/**
 * Parses a raw stdin chunk into one or more KeyEvents (handles UTF-8 CJK input,
 * VT100/xterm arrow & nav escape sequences, Ctrl combos, and pasted chunks).
 */
export function parseInputChunk(buf: Buffer): KeyEvent[] {
  const str = buf.toString('utf8');
  const events: KeyEvent[] = [];
  let i = 0;

  while (i < str.length) {
    const ch = str[i];
    const code = ch.charCodeAt(0);

    // Escape sequences
    if (code === 0x1b) {
      if (i + 1 >= str.length) {
        events.push({
          name: 'escape',
          char: '',
          ctrl: false,
          shift: false,
          meta: false,
          raw: '\x1b',
        });
        i += 1;
        continue;
      }

      const next = str[i + 1];
      if (next === '[') {
        // CSI sequence
        const rest = str.slice(i + 2);
        const m = rest.match(/^([0-9;]*)([A-Za-z~])/);
        if (m) {
          const params = m[1];
          const final = m[2];
          const consumed = 2 + m[0].length;
          const raw = str.slice(i, i + consumed);
          i += consumed;

          let name = 'unknown';
          let shift = false;
          if (final === 'A') name = 'up';
          else if (final === 'B') name = 'down';
          else if (final === 'C') name = 'right';
          else if (final === 'D') name = 'left';
          else if (final === 'H') name = 'home';
          else if (final === 'F') name = 'end';
          else if (final === 'Z') {
            name = 'tab';
            shift = true;
          } else if (final === '~') {
            if (params === '1' || params === '7') name = 'home';
            else if (params === '4' || params === '8') name = 'end';
            else if (params === '3') name = 'delete';
            else if (params === '5') name = 'pageup';
            else if (params === '6') name = 'pagedown';
          }

          events.push({ name, char: '', ctrl: false, shift, meta: false, raw });
          continue;
        }
      } else if (next === 'O' && i + 2 < str.length) {
        const final = str[i + 2];
        const raw = str.slice(i, i + 3);
        i += 3;
        const map: Record<string, string> = {
          A: 'up',
          B: 'down',
          C: 'right',
          D: 'left',
          H: 'home',
          F: 'end',
        };
        events.push({
          name: map[final] ?? 'unknown',
          char: '',
          ctrl: false,
          shift: false,
          meta: false,
          raw,
        });
        continue;
      }

      events.push({
        name: 'escape',
        char: '',
        ctrl: false,
        shift: false,
        meta: false,
        raw: '\x1b',
      });
      i += 1;
      continue;
    }

    // Enter
    if (code === 0x0d || code === 0x0a) {
      events.push({
        name: 'enter',
        char: '\n',
        ctrl: false,
        shift: false,
        meta: false,
        raw: ch,
      });
      i += 1;
      continue;
    }

    // Tab
    if (code === 0x09) {
      events.push({
        name: 'tab',
        char: '\t',
        ctrl: false,
        shift: false,
        meta: false,
        raw: ch,
      });
      i += 1;
      continue;
    }

    // Backspace (0x7f or 0x08)
    if (code === 0x7f || code === 0x08) {
      events.push({
        name: 'backspace',
        char: '',
        ctrl: false,
        shift: false,
        meta: false,
        raw: ch,
      });
      i += 1;
      continue;
    }

    // Ctrl+A .. Ctrl+Z (0x01 .. 0x1a)
    if (code >= 0x01 && code <= 0x1a) {
      const letter = String.fromCharCode(code + 96);
      events.push({
        name: letter,
        char: '',
        ctrl: true,
        shift: false,
        meta: false,
        raw: ch,
      });
      i += 1;
      continue;
    }

    // Normal printable / UTF-8 character (handle surrogate pairs)
    const cp = str.codePointAt(i)!;
    const glyph = String.fromCodePoint(cp);
    i += glyph.length;
    events.push({
      name: glyph,
      char: glyph,
      ctrl: false,
      shift: glyph.length === 1 && glyph >= 'A' && glyph <= 'Z',
      meta: false,
      raw: glyph,
    });
  }

  return events;
}

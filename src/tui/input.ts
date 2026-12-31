export interface KeyEvent {
  name: string;
  char: string;
  ctrl: boolean;
  shift: boolean;
  meta: boolean;
  raw: string;
}

function decodeCsiModifiers(modStr: string | undefined): {
  shift: boolean;
  meta: boolean;
  ctrl: boolean;
} {
  if (!modStr) {
    return { shift: false, meta: false, ctrl: false };
  }
  const mod = Number.parseInt(modStr.split(':')[0], 10);
  if (!Number.isFinite(mod) || mod <= 1) {
    return { shift: false, meta: false, ctrl: false };
  }
  const bits = mod - 1;
  return {
    shift: Boolean(bits & 1),
    meta: Boolean(bits & 2),
    ctrl: Boolean(bits & 4),
  };
}

/**
 * Parses a raw stdin chunk into one or more KeyEvents.
 *
 * Supports:
 * - UTF-8 / CJK IME input & multi-line pasted text
 * - VT100/xterm/application arrow, PageUp/PageDown, Home/End, Delete keys
 * - Ctrl+Enter across Windows ConPTY (standalone 0x0a), xterm modifyOtherKeys
 *   (`\x1b[27;5;13~`), and CSI u (`\x1b[13;5u`)
 * - Shift+Enter (`\x1b[13;2u` / `\x1b[27;2;13~`)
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
        const m = rest.match(/^([0-9;:]*)([A-Za-z~])/);
        if (m) {
          const params = m[1];
          const final = m[2];
          const consumed = 2 + m[0].length;
          const raw = str.slice(i, i + consumed);
          i += consumed;

          const parts = params ? params.split(';') : [];

          // CSI u (Kitty keyboard protocol / xterm.js): e.g. \x1b[13;5u
          if (final === 'u') {
            const keyCode = Number.parseInt(parts[0]?.split(':')[0] || '', 10);
            const mods = decodeCsiModifiers(parts[1]);
            if (keyCode === 13) {
              events.push({
                name: 'enter',
                char: mods.ctrl ? '' : '\n',
                ctrl: mods.ctrl,
                shift: mods.shift,
                meta: mods.meta,
                raw,
              });
              continue;
            }
            if (keyCode === 9) {
              events.push({
                name: 'tab',
                char: mods.ctrl || mods.shift ? '' : '\t',
                ctrl: mods.ctrl,
                shift: mods.shift,
                meta: mods.meta,
                raw,
              });
              continue;
            }
            if (keyCode === 27) {
              events.push({
                name: 'escape',
                char: '',
                ctrl: mods.ctrl,
                shift: mods.shift,
                meta: mods.meta,
                raw,
              });
              continue;
            }
            if (keyCode === 127 || keyCode === 8) {
              events.push({
                name: 'backspace',
                char: '',
                ctrl: mods.ctrl,
                shift: mods.shift,
                meta: mods.meta,
                raw,
              });
              continue;
            }
            if (Number.isFinite(keyCode) && keyCode >= 32) {
              const glyph = String.fromCodePoint(keyCode);
              events.push({
                name: mods.ctrl ? glyph.toLowerCase() : glyph,
                char: mods.ctrl ? '' : glyph,
                ctrl: mods.ctrl,
                shift: mods.shift,
                meta: mods.meta,
                raw,
              });
              continue;
            }
          }

          // xterm modifyOtherKeys format 2: \x1b[27;<mod>;<keycode>~
          if (final === '~' && parts[0] === '27' && parts.length >= 3) {
            const mods = decodeCsiModifiers(parts[1]);
            const keyCode = Number.parseInt(parts[2], 10);
            if (keyCode === 13) {
              events.push({
                name: 'enter',
                char: mods.ctrl ? '' : '\n',
                ctrl: mods.ctrl,
                shift: mods.shift,
                meta: mods.meta,
                raw,
              });
              continue;
            }
            if (keyCode === 27) {
              events.push({
                name: 'escape',
                char: '',
                ctrl: mods.ctrl,
                shift: mods.shift,
                meta: mods.meta,
                raw,
              });
              continue;
            }
          }

          const mods =
            parts.length >= 2
              ? decodeCsiModifiers(parts[1])
              : { shift: false, meta: false, ctrl: false };

          let name = 'unknown';
          let shift = mods.shift;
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
            const firstNum = parts[0];
            if (firstNum === '1' || firstNum === '7') name = 'home';
            else if (firstNum === '4' || firstNum === '8') name = 'end';
            else if (firstNum === '3') name = 'delete';
            else if (firstNum === '5') name = 'pageup';
            else if (firstNum === '6') name = 'pagedown';
          }

          events.push({
            name,
            char: '',
            ctrl: mods.ctrl,
            shift,
            meta: mods.meta,
            raw,
          });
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
          M: 'enter',
        };
        events.push({
          name: map[final] ?? 'unknown',
          char: final === 'M' ? '\n' : '',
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

    // Plain Enter (\r) or pasted CRLF (\r\n)
    if (code === 0x0d) {
      const hasLf = i + 1 < str.length && str.charCodeAt(i + 1) === 0x0a;
      events.push({
        name: 'enter',
        char: '\n',
        ctrl: false,
        shift: false,
        meta: false,
        raw: hasLf ? '\r\n' : '\r',
      });
      i += hasLf ? 2 : 1;
      continue;
    }

    // Standalone 0x0a (\n): Windows ConPTY / VS Code terminal sends LF for Ctrl+Enter!
    // Inside a multi-character pasted chunk, treat \n as a normal newline instead.
    if (code === 0x0a) {
      const isCtrlEnter = str.length === 1;
      events.push({
        name: 'enter',
        char: isCtrlEnter ? '' : '\n',
        ctrl: isCtrlEnter,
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

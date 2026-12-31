const NAMED_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  copy: '©',
  reg: '®',
  mdash: '—',
  ndash: '–',
  hellip: '…',
  middot: '·',
  laquo: '«',
  raquo: '»',
};

export function decodeHtmlEntities(input: string): string {
  return input.replace(/&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z]+);/g, (full, body: string) => {
    if (body.startsWith('#x') || body.startsWith('#X')) {
      const code = Number.parseInt(body.slice(2), 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : full;
    }
    if (body.startsWith('#')) {
      const code = Number.parseInt(body.slice(1), 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : full;
    }
    return NAMED_ENTITIES[body] ?? full;
  });
}

function getAttr(attrs: string, name: string): string {
  const re = new RegExp(
    `(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`,
    'i'
  );
  const m = attrs.match(re);
  if (!m) {
    return '';
  }
  return decodeHtmlEntities(m[1] ?? m[2] ?? m[3] ?? '').trim();
}

function resolveUrl(raw: string, baseUrl: string): string {
  const url = raw.trim();
  if (!url) {
    return '';
  }
  if (/^(https?:|mailto:)/i.test(url)) {
    return url;
  }
  if (url.startsWith('//')) {
    return `https:${url}`;
  }
  const cleanBase = baseUrl.replace(/\/+$/, '');
  if (url.startsWith('/')) {
    return `${cleanBase}${url}`;
  }
  return `${cleanBase}/${url}`;
}

function stripTags(html: string): string {
  return decodeHtmlEntities(html.replace(/<[^>]+>/g, ''));
}

function formatInlineCode(code: string): string {
  const clean = code.replace(/\r?\n/g, ' ');
  if (clean.includes('`')) {
    return `\`\` ${clean} \`\``;
  }
  return `\`${clean}\``;
}

/**
 * Converts sb.sb rendered `body_html` into clean, distraction-free reader Markdown.
 *
 * Per sb.sb API spec §三:
 * - `<img class="smoji">` -> inline sticker label `[表情: ...]`
 * - `<img class="emoji">` -> inline Unicode emoji (`alt`)
 * - other `<img>` -> clean reader link `[查看图片: ...](url)` (no visual clutter)
 * - relative URLs are resolved against `baseUrl`
 */
export function htmlToReaderMarkdown(html: string, baseUrl = 'https://sb.sb'): string {
  if (!html) {
    return '';
  }

  const placeholders: string[] = [];
  let s = convertHtmlInner(html, baseUrl, placeholders);

  // Restore stashed blocks once at top level (handles nested stashed blocks safely)
  for (let i = 0; i < 6; i++) {
    if (!s.includes('\u0000BLOCK_')) {
      break;
    }
    s = s.replace(/\u0000BLOCK_(\d+)\u0000/g, (_m, idx: string) => {
      return placeholders[Number(idx)] ?? '';
    });
  }

  return s
    .split('\n')
    .map((line) => line.replace(/[ \t]+$/g, ''))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function convertHtmlInner(
  html: string,
  baseUrl: string,
  placeholders: string[]
): string {
  let s = html.replace(/\r\n?/g, '\n');

  // Remove script/style completely
  s = s.replace(/<script\b[\s\S]*?<\/script>/gi, '');
  s = s.replace(/<style\b[\s\S]*?<\/style>/gi, '');

  const stash = (content: string): string => {
    const idx = placeholders.length;
    placeholders.push(content);
    return `\u0000BLOCK_${idx}\u0000`;
  };

  s = s.replace(
    /<pre\b[^>]*>\s*<code\b([^>]*)>([\s\S]*?)<\/code>\s*<\/pre>/gi,
    (_m, attrs: string, inner: string) => {
      const cls = getAttr(attrs, 'class');
      const langMatch = cls.match(/(?:language|lang)-([a-zA-Z0-9_+-]+)/);
      const lang = langMatch ? langMatch[1] : '';
      const text = stripTags(inner).replace(/^\n+|\n+$/g, '');
      return `\n\n${stash(`\`\`\`${lang}\n${text}\n\`\`\``)}\n\n`;
    }
  );

  s = s.replace(/<pre\b[^>]*>([\s\S]*?)<\/pre>/gi, (_m, inner: string) => {
    const text = stripTags(inner).replace(/^\n+|\n+$/g, '');
    return `\n\n${stash(`\`\`\`\n${text}\n\`\`\``)}\n\n`;
  });

  // Inline <code>
  s = s.replace(/<code\b[^>]*>([\s\S]*?)<\/code>/gi, (_m, inner: string) => {
    return stash(formatInlineCode(stripTags(inner)));
  });

  // Images: distinguish smoji / emoji / regular post images
  s = s.replace(/<img\b([^>]*)>/gi, (_m, attrs: string) => {
    const cls = ` ${getAttr(attrs, 'class')} `;
    const alt = getAttr(attrs, 'alt');
    const src = resolveUrl(getAttr(attrs, 'src'), baseUrl);

    if (/\bsmoji\b/i.test(cls)) {
      return alt ? `[表情:${alt}]` : '[表情]';
    }
    if (/\bemoji\b/i.test(cls)) {
      return alt || '';
    }
    // Omit noisy UUID / hex hash filenames from alt label for cleaner reader output
    const isHashFilename =
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(\.[a-z0-9]+)?$/i.test(
        alt
      ) || /^[0-9a-f]{16,}(\.[a-z0-9]+)?$/i.test(alt);
    const label = alt && !isHashFilename ? `查看图片: ${alt}` : '查看图片';
    return src ? stash(`[${label}](${src})`) : `[${label}]`;
  });

  // Videos & audio
  s = s.replace(/<video\b([^>]*)>([\s\S]*?)<\/video>/gi, (_m, attrs: string, inner: string) => {
    const srcAttr = getAttr(attrs, 'src');
    const sourceMatch = inner.match(/<source\b([^>]*)>/i);
    const src = resolveUrl(
      srcAttr || (sourceMatch ? getAttr(sourceMatch[1], 'src') : ''),
      baseUrl
    );
    return src ? `\n${stash(`[播放视频](${src})`)}\n` : '\n[视频]\n';
  });

  s = s.replace(/<audio\b([^>]*)>([\s\S]*?)<\/audio>/gi, (_m, attrs: string, inner: string) => {
    const srcAttr = getAttr(attrs, 'src');
    const sourceMatch = inner.match(/<source\b([^>]*)>/i);
    const src = resolveUrl(
      srcAttr || (sourceMatch ? getAttr(sourceMatch[1], 'src') : ''),
      baseUrl
    );
    return src ? `\n${stash(`[播放音频](${src})`)}\n` : '\n[音频]\n';
  });

  // Tables (simple GFM pipe conversion)
  s = s.replace(/<table\b[^>]*>([\s\S]*?)<\/table>/gi, (_m, tableHtml: string) => {
    const rows: string[][] = [];
    const rowRe = /<tr\b[^>]*>([\s\S]*?)<\/tr>/gi;
    let rm: RegExpExecArray | null;
    while ((rm = rowRe.exec(tableHtml)) !== null) {
      const cells: string[] = [];
      const cellRe = /<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/gi;
      let cm: RegExpExecArray | null;
      while ((cm = cellRe.exec(rm[1])) !== null) {
        const cellMd = convertHtmlInner(cm[1], baseUrl, placeholders)
          .replace(/\n+/g, ' ')
          .replace(/\|/g, '\\|')
          .trim();
        cells.push(cellMd);
      }
      if (cells.length > 0) {
        rows.push(cells);
      }
    }
    if (rows.length === 0) {
      return '';
    }
    const cols = Math.max(...rows.map((r) => r.length));
    const padRow = (r: string[]): string =>
      `| ${Array.from({ length: cols }, (_, i) => r[i] ?? '').join(' | ')} |`;
    const lines = [
      padRow(rows[0]),
      `| ${Array.from({ length: cols }, () => '---').join(' | ')} |`,
      ...rows.slice(1).map(padRow),
    ];
    return `\n\n${stash(lines.join('\n'))}\n\n`;
  });

  // Blockquotes (process inner recursively sharing placeholders)
  s = s.replace(/<blockquote\b[^>]*>([\s\S]*?)<\/blockquote>/gi, (_m, inner: string) => {
    const innerMd = convertHtmlInner(inner, baseUrl, placeholders).trim();
    if (!innerMd) {
      return '';
    }
    const quoted = innerMd
      .split('\n')
      .map((line) => (line.trim() ? `> ${line}` : '>'))
      .join('\n');
    return `\n\n${stash(quoted)}\n\n`;
  });

  // Headings (offset by +2 so post headings stay below document # Title & ## Floor)
  s = s.replace(/<h([1-6])\b[^>]*>([\s\S]*?)<\/h\1>/gi, (_m, lvl: string, inner: string) => {
    const level = Math.min(6, Number(lvl) + 2);
    const text = stripTags(inner).replace(/\s+/g, ' ').trim();
    return text ? `\n\n${'#'.repeat(level)} ${text}\n\n` : '';
  });

  // Links
  s = s.replace(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi, (_m, attrs: string, inner: string) => {
    const href = resolveUrl(getAttr(attrs, 'href'), baseUrl);
    const text = inner.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
    const decodedText = decodeHtmlEntities(text);
    if (!href) {
      return decodedText;
    }
    if (!decodedText) {
      return stash(`[${href}](${href})`);
    }
    if (/^\u0000BLOCK_\d+\u0000$/.test(decodedText)) {
      return decodedText;
    }
    return stash(`[${decodedText}](${href})`);
  });

  // Lists
  s = s.replace(/<ol\b[^>]*>([\s\S]*?)<\/ol>/gi, (_m, inner: string) => {
    let idx = 0;
    const body = inner.replace(/<li\b[^>]*>([\s\S]*?)<\/li>/gi, (_lm, li: string) => {
      idx += 1;
      const itemText = convertHtmlInner(li, baseUrl, placeholders)
        .trim()
        .replace(/\n/g, '\n   ');
      return `\n${idx}. ${itemText}`;
    });
    return `\n\n${body.trim()}\n\n`;
  });

  s = s.replace(/<ul\b[^>]*>([\s\S]*?)<\/ul>/gi, (_m, inner: string) => {
    const body = inner.replace(/<li\b[^>]*>([\s\S]*?)<\/li>/gi, (_lm, li: string) => {
      const itemText = convertHtmlInner(li, baseUrl, placeholders)
        .trim()
        .replace(/\n/g, '\n  ');
      return `\n- ${itemText}`;
    });
    return `\n\n${body.trim()}\n\n`;
  });

  // Inline emphasis
  s = s.replace(/<(?:strong|b)\b[^>]*>([\s\S]*?)<\/(?:strong|b)>/gi, (_m, inner: string) => {
    const t = inner.trim();
    return t ? `**${t}**` : '';
  });
  s = s.replace(/<(?:em|i)\b[^>]*>([\s\S]*?)<\/(?:em|i)>/gi, (_m, inner: string) => {
    const t = inner.trim();
    return t ? `*${t}*` : '';
  });
  s = s.replace(/<(?:del|s)\b[^>]*>([\s\S]*?)<\/(?:del|s)>/gi, (_m, inner: string) => {
    const t = inner.trim();
    return t ? `~~${t}~~` : '';
  });

  // Line breaks & blocks
  s = s.replace(/<hr\b[^>]*\/?>/gi, '\n\n---\n\n');
  s = s.replace(/<br\b[^>]*\/?>/gi, '\n');
  s = s.replace(/<\/(?:p|div|section|article|header|footer|figure|figcaption)>/gi, '\n\n');
  s = s.replace(/<(?:p|div|section|article|header|footer|figure|figcaption)\b[^>]*>/gi, '');

  // Strip remaining tags & decode entities
  s = s.replace(/<[^>]+>/g, '');
  s = decodeHtmlEntities(s);

  return s
    .split('\n')
    .map((line) => line.replace(/[ \t]+$/g, ''))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * Compact plain-text summary suitable for single-line notification previews or TUI snippets.
 */
export function htmlToPlainText(html: string, baseUrl = 'https://sb.sb'): string {
  return htmlToReaderMarkdown(html, baseUrl)
    .replace(/```[\s\S]*?```/g, '[代码块]')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/[*_~`#>]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

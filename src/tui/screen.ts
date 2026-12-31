import { padEndWidth, stringWidth, truncateWidth } from './width';

export const ANSI = {
  reset: '\x1b[0m',
  bold: '\x1b[1m',
  dim: '\x1b[2m',
  inverse: '\x1b[7m',
  fgCyan: '\x1b[36m',
  fgGreen: '\x1b[32m',
  fgYellow: '\x1b[33m',
  fgRed: '\x1b[31m',
  fgGray: '\x1b[90m',
  fgWhite: '\x1b[97m',
  bgBlue: '\x1b[44m',
  bgGray: '\x1b[100m',
  altScreenOn: '\x1b[?1049h',
  altScreenOff: '\x1b[?1049l',
  modifyOtherKeysOn: '\x1b[>4;1m',
  modifyOtherKeysOff: '\x1b[>4;0m',
  cursorHide: '\x1b[?25l',
  cursorShow: '\x1b[?25h',
  clearScreen: '\x1b[2J',
  home: '\x1b[H',
  clearLine: '\x1b[2K',
};

export function style(text: string, ...codes: string[]): string {
  if (codes.length === 0) {
    return text;
  }
  return `${codes.join('')}${text}${ANSI.reset}`;
}

export class TerminalScreen {
  private active = false;
  private resizeHandler?: () => void;

  public get cols(): number {
    return Math.max(40, process.stdout.columns || 100);
  }

  public get rows(): number {
    return Math.max(12, process.stdout.rows || 30);
  }

  public enter(onResize: () => void): void {
    if (this.active) {
      return;
    }
    this.active = true;
    this.resizeHandler = onResize;
    process.stdout.on('resize', onResize);
    if (process.stdin.isTTY) {
      process.stdin.setRawMode(true);
    }
    process.stdin.resume();
    process.stdout.write(
      ANSI.altScreenOn +
        ANSI.modifyOtherKeysOn +
        ANSI.cursorHide +
        ANSI.clearScreen +
        ANSI.home
    );
  }

  public suspend(): void {
    if (!this.active) {
      return;
    }
    if (process.stdin.isTTY) {
      process.stdin.setRawMode(false);
    }
    process.stdin.pause();
    process.stdout.write(
      ANSI.modifyOtherKeysOff + ANSI.cursorShow + ANSI.altScreenOff
    );
  }

  public resume(): void {
    if (!this.active) {
      return;
    }
    if (process.stdin.isTTY) {
      process.stdin.setRawMode(true);
    }
    process.stdin.resume();
    process.stdout.write(
      ANSI.altScreenOn +
        ANSI.modifyOtherKeysOn +
        ANSI.cursorHide +
        ANSI.clearScreen +
        ANSI.home
    );
  }

  public leave(): void {
    if (!this.active) {
      return;
    }
    this.active = false;
    if (this.resizeHandler) {
      process.stdout.off('resize', this.resizeHandler);
      this.resizeHandler = undefined;
    }
    if (process.stdin.isTTY) {
      try {
        process.stdin.setRawMode(false);
      } catch {
        // ignore
      }
    }
    process.stdin.pause();
    process.stdout.write(
      ANSI.reset + ANSI.modifyOtherKeysOff + ANSI.cursorShow + ANSI.altScreenOff
    );
  }

  public render(lines: string[], showCursorAt?: { row: number; col: number }): void {
    if (!this.active) {
      return;
    }
    const maxRows = this.rows;
    const maxCols = this.cols;
    const out: string[] = [ANSI.cursorHide, ANSI.home];

    for (let r = 0; r < maxRows; r++) {
      const line = lines[r] ?? '';
      out.push(`\x1b[${r + 1};1H${ANSI.clearLine}${line}`);
    }

    if (showCursorAt) {
      const rr = Math.min(maxRows, Math.max(1, showCursorAt.row + 1));
      const cc = Math.min(maxCols, Math.max(1, showCursorAt.col + 1));
      out.push(`\x1b[${rr};${cc}H${ANSI.cursorShow}`);
    }

    process.stdout.write(out.join(''));
  }

  public bar(left: string, right: string, bg: string = ANSI.inverse): string {
    const width = this.cols;
    const rightStr = right ? ` ${right} ` : '';
    const rightTrunc = rightStr
      ? truncateWidth(rightStr, Math.floor(width / 2))
      : '';
    const rightCols = stringWidth(rightTrunc);
    const leftBudget = Math.max(8, width - rightCols);
    const leftTrunc = truncateWidth(` ${left}`, leftBudget);
    const full =
      padEndWidth(leftTrunc, Math.max(0, width - rightCols)) + rightTrunc;
    return style(padEndWidth(full, width), bg);
  }
}

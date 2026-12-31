import * as vscode from 'vscode';
import { stringWidth } from '../tui/width';

const TOAST_MAX_DISPLAY_COLS = 36;

/**
 * Displays a post/reply server result message without truncation:
 * - Short single-line messages use a lightweight VS Code toast.
 * - Longer or multi-line messages open a modal dialog whose `detail`
 *   section wraps cleanly and displays 100% of the text.
 */
export async function showFullNotice(
  title: string,
  message: string,
  actions: string[] = []
): Promise<string | undefined> {
  const clean = message.trim() || title;
  const isLong =
    clean.includes('\n') || stringWidth(clean) > TOAST_MAX_DISPLAY_COLS;

  if (isLong) {
    return vscode.window.showInformationMessage(
      title,
      { modal: true, detail: clean },
      ...actions
    );
  }

  return vscode.window.showInformationMessage(clean, ...actions);
}

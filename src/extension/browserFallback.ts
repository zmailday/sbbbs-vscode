import * as vscode from 'vscode';
import { SbbbsConfig } from '../core/config';

export async function openUrlInBrowser(
  url: string,
  config: SbbbsConfig
): Promise<void> {
  if (config.browserMode === 'integrated') {
    try {
      await vscode.commands.executeCommand('simpleBrowser.show', url);
      return;
    } catch {
      // Fall back to external system browser if integrated browser is unavailable.
    }
  }
  await vscode.env.openExternal(vscode.Uri.parse(url));
}

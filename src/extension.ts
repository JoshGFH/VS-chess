import * as vscode from 'vscode';
import { ChessPanel } from './ChessPanel';

export function activate(context: vscode.ExtensionContext) {
  context.subscriptions.push(
    vscode.commands.registerCommand('chess.newGame', () => {
      ChessPanel.create(context, 'create');
    }),

    vscode.commands.registerCommand('chess.joinGame', async () => {
      const code = await vscode.window.showInputBox({
        prompt: 'Enter the 4-character room code from your teammate',
        placeHolder: 'e.g. XK7Q',
        validateInput: v => (v && v.trim().length >= 2) ? null : 'Enter a valid room code'
      });
      if (code) {
        ChessPanel.create(context, 'join', code.trim().toUpperCase());
      }
    })
  );
}

export function deactivate() {}

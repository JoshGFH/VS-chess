import * as vscode from 'vscode';
import * as path from 'path';

export class ChessPanel {
  private static instance: ChessPanel | undefined;
  private readonly panel: vscode.WebviewPanel;

  private constructor(
    context: vscode.ExtensionContext,
    mode: 'create' | 'join',
    roomCode?: string
  ) {
    this.panel = vscode.window.createWebviewPanel(
      'chessGame',
      'Chess',
      vscode.ViewColumn.Beside,
      {
        enableScripts: true,
        retainContextWhenHidden: true,
        localResourceRoots: [
          vscode.Uri.file(path.join(context.extensionPath, 'media'))
        ]
      }
    );

    const serverUrl = vscode.workspace
      .getConfiguration('chess')
      .get<string>('serverUrl') ?? '';

    this.panel.webview.html = this.buildHtml(context, serverUrl, mode, roomCode);

    this.panel.onDidDispose(() => {
      ChessPanel.instance = undefined;
    });
  }

  static create(
    context: vscode.ExtensionContext,
    mode: 'create' | 'join',
    roomCode?: string
  ) {
    if (ChessPanel.instance) {
      ChessPanel.instance.panel.reveal();
      return;
    }
    ChessPanel.instance = new ChessPanel(context, mode, roomCode);
  }

  private buildHtml(
    context: vscode.ExtensionContext,
    serverUrl: string,
    mode: string,
    roomCode: string | undefined
  ): string {
    const webview = this.panel.webview;
    const nonce = [...Array(16)].map(() => Math.random().toString(36)[2]).join('');

    const jsUri = webview.asWebviewUri(
      vscode.Uri.file(path.join(context.extensionPath, 'media', 'webview.js'))
    );
    const cssUri = webview.asWebviewUri(
      vscode.Uri.file(path.join(context.extensionPath, 'media', 'webview.css'))
    );

    const config = JSON.stringify({ serverUrl, mode, roomCode: roomCode ?? null });

    return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta http-equiv="Content-Security-Policy"
    content="default-src 'none';
             script-src 'nonce-${nonce}';
             style-src ${webview.cspSource} 'unsafe-inline';
             connect-src wss: ws:;">
  <link rel="stylesheet" href="${cssUri}">
  <title>Chess</title>
</head>
<body>
  <div id="status-bar">
    <span id="status-text">Connecting...</span>
    <span id="room-code"></span>
  </div>

  <div id="main-area">
    <div id="board-container">
      <div id="board"></div>
    </div>
    <div id="sidebar">
      <div id="move-list"></div>
      <div id="controls">
        <button id="resign-btn" disabled>Resign</button>
      </div>
    </div>
  </div>

  <div id="overlay" class="hidden">
    <div id="overlay-text"></div>
    <button id="new-game-btn">New Game</button>
  </div>

  <script nonce="${nonce}">window.__CHESS__ = ${config};</script>
  <script nonce="${nonce}" src="${jsUri}"></script>
</body>
</html>`;
  }
}

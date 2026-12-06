import * as vscode from 'vscode';
import { Analysis } from './analysis/graph';
import { BODY } from './webviewBody';

/** Webview panel hosting the interactive graph (media/graph.js). One instance at a time. */
export class GraphPanel {
  static current: GraphPanel | undefined;
  private readonly panel: vscode.WebviewPanel;
  private disposables: vscode.Disposable[] = [];

  static show(extensionUri: vscode.Uri, analysis: Analysis, root: vscode.Uri, onRefresh: () => void) {
    if (GraphPanel.current) {
      GraphPanel.current.panel.reveal(vscode.ViewColumn.Beside);
      GraphPanel.current.update(analysis);
      return;
    }
    const panel = vscode.window.createWebviewPanel('depgraph', 'Dependency Graph', vscode.ViewColumn.Beside, {
      enableScripts: true,
      retainContextWhenHidden: true,
      localResourceRoots: [vscode.Uri.joinPath(extensionUri, 'media')],
    });
    GraphPanel.current = new GraphPanel(panel, extensionUri, root, onRefresh);
    GraphPanel.current.update(analysis);
  }

  private constructor(panel: vscode.WebviewPanel, extensionUri: vscode.Uri, private root: vscode.Uri, onRefresh: () => void) {
    this.panel = panel;
    this.panel.iconPath = vscode.Uri.joinPath(extensionUri, 'media', 'icon.svg');
    this.panel.webview.html = this.html(extensionUri);
    this.panel.onDidDispose(() => this.dispose(), null, this.disposables);
    this.panel.webview.onDidReceiveMessage(async (msg) => {
      if (msg.type === 'open' && typeof msg.path === 'string' && !msg.path.startsWith('pkg:')) {
        const doc = await vscode.workspace.openTextDocument(vscode.Uri.joinPath(this.root, msg.path));
        const line = Math.max(0, (msg.line ?? 1) - 1);
        await vscode.window.showTextDocument(doc, { viewColumn: vscode.ViewColumn.One, selection: new vscode.Range(line, 0, line, 0) });
      } else if (msg.type === 'refresh') {
        onRefresh();
      } else if (msg.type === 'copy' && typeof msg.text === 'string') {
        await vscode.env.clipboard.writeText(msg.text);
        vscode.window.showInformationMessage('DepGraph: copied to clipboard');
      }
    }, null, this.disposables);
  }

  update(analysis: Analysis) {
    this.panel.webview.postMessage({ type: 'data', analysis });
  }

  focus(path: string) {
    this.panel.webview.postMessage({ type: 'focus', path });
  }

  private html(extensionUri: vscode.Uri): string {
    const w = this.panel.webview;
    const script = w.asWebviewUri(vscode.Uri.joinPath(extensionUri, 'media', 'graph.js'));
    const style = w.asWebviewUri(vscode.Uri.joinPath(extensionUri, 'media', 'graph.css'));
    const nonce = [...Array(32)].map(() => Math.random().toString(36)[2]).join('');
    return `<!doctype html><html lang="en"><head><meta charset="utf-8">
      <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${w.cspSource} 'unsafe-inline'; script-src 'nonce-${nonce}';">
      <meta name="viewport" content="width=device-width, initial-scale=1"><link rel="stylesheet" href="${style}"><title>Dependency Graph</title></head>
      <body>${BODY}<script nonce="${nonce}" src="${script}"></script></body></html>`;
  }

  private dispose() {
    GraphPanel.current = undefined;
    this.disposables.forEach((d) => d.dispose());
  }
}

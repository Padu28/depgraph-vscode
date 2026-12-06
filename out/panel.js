"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
exports.GraphPanel = void 0;
const vscode = __importStar(require("vscode"));
const webviewBody_1 = require("./webviewBody");
/** Webview panel hosting the interactive graph (media/graph.js). One instance at a time. */
class GraphPanel {
    root;
    static current;
    panel;
    disposables = [];
    static show(extensionUri, analysis, root, onRefresh) {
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
    constructor(panel, extensionUri, root, onRefresh) {
        this.root = root;
        this.panel = panel;
        this.panel.iconPath = vscode.Uri.joinPath(extensionUri, 'media', 'icon.svg');
        this.panel.webview.html = this.html(extensionUri);
        this.panel.onDidDispose(() => this.dispose(), null, this.disposables);
        this.panel.webview.onDidReceiveMessage(async (msg) => {
            if (msg.type === 'open' && typeof msg.path === 'string' && !msg.path.startsWith('pkg:')) {
                const doc = await vscode.workspace.openTextDocument(vscode.Uri.joinPath(this.root, msg.path));
                const line = Math.max(0, (msg.line ?? 1) - 1);
                await vscode.window.showTextDocument(doc, { viewColumn: vscode.ViewColumn.One, selection: new vscode.Range(line, 0, line, 0) });
            }
            else if (msg.type === 'refresh') {
                onRefresh();
            }
            else if (msg.type === 'copy' && typeof msg.text === 'string') {
                await vscode.env.clipboard.writeText(msg.text);
                vscode.window.showInformationMessage('DepGraph: copied to clipboard');
            }
        }, null, this.disposables);
    }
    update(analysis) {
        this.panel.webview.postMessage({ type: 'data', analysis });
    }
    focus(path) {
        this.panel.webview.postMessage({ type: 'focus', path });
    }
    html(extensionUri) {
        const w = this.panel.webview;
        const script = w.asWebviewUri(vscode.Uri.joinPath(extensionUri, 'media', 'graph.js'));
        const style = w.asWebviewUri(vscode.Uri.joinPath(extensionUri, 'media', 'graph.css'));
        const nonce = [...Array(32)].map(() => Math.random().toString(36)[2]).join('');
        return `<!doctype html><html lang="en"><head><meta charset="utf-8">
      <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${w.cspSource} 'unsafe-inline'; script-src 'nonce-${nonce}';">
      <meta name="viewport" content="width=device-width, initial-scale=1"><link rel="stylesheet" href="${style}"><title>Dependency Graph</title></head>
      <body>${webviewBody_1.BODY}<script nonce="${nonce}" src="${script}"></script></body></html>`;
    }
    dispose() {
        GraphPanel.current = undefined;
        this.disposables.forEach((d) => d.dispose());
    }
}
exports.GraphPanel = GraphPanel;
//# sourceMappingURL=panel.js.map
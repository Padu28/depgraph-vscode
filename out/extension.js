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
exports.activate = activate;
exports.deactivate = deactivate;
const vscode = __importStar(require("vscode"));
const graph_1 = require("./analysis/graph");
const panel_1 = require("./panel");
const GLOB = '**/*.{ts,tsx,js,jsx,mjs,cjs,mts,cts,py}';
const DEFAULT_EXCLUDE = '**/{node_modules,dist,out,build,.git,.next,coverage,__pycache__,.venv,venv,site-packages}/**';
let latest;
let root;
let status;
let diagnostics;
let running;
function activate(context) {
    status = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 50);
    status.command = 'depgraph.show';
    status.tooltip = 'DepGraph: open the dependency graph';
    diagnostics = vscode.languages.createDiagnosticCollection('depgraph');
    context.subscriptions.push(status, diagnostics);
    context.subscriptions.push(vscode.commands.registerCommand('depgraph.show', async () => {
        const a = await refresh(true);
        if (a && root)
            panel_1.GraphPanel.show(context.extensionUri, a, root, () => refresh(true));
    }), vscode.commands.registerCommand('depgraph.focusCurrent', async () => {
        const editor = vscode.window.activeTextEditor;
        const a = latest ?? (await refresh(true));
        if (!a || !root || !editor)
            return;
        const rel = vscode.workspace.asRelativePath(editor.document.uri, false).replace(/\\/g, '/');
        panel_1.GraphPanel.show(context.extensionUri, a, root, () => refresh(true));
        panel_1.GraphPanel.current?.focus(rel);
    }), vscode.commands.registerCommand('depgraph.refresh', () => refresh(true)));
    // Re-analyse (debounced) when source files change.
    let timer;
    const schedule = () => { clearTimeout(timer); timer = setTimeout(() => refresh(false), 800); };
    const watcher = vscode.workspace.createFileSystemWatcher(GLOB);
    watcher.onDidChange(schedule);
    watcher.onDidCreate(schedule);
    watcher.onDidDelete(schedule);
    context.subscriptions.push(watcher, vscode.workspace.onDidChangeConfiguration((e) => e.affectsConfiguration('depgraph') && schedule()));
    if (vscode.workspace.workspaceFolders?.length)
        refresh(false);
}
function deactivate() { }
async function refresh(showProgress) {
    if (running)
        return running;
    const folder = vscode.workspace.workspaceFolders?.[0];
    if (!folder) {
        if (showProgress)
            vscode.window.showWarningMessage('DepGraph: open a folder first.');
        return undefined;
    }
    root = folder.uri;
    const work = async () => {
        const cfg = vscode.workspace.getConfiguration('depgraph');
        const exclude = [DEFAULT_EXCLUDE, ...cfg.get('exclude', [])].join(',');
        const max = cfg.get('maxFiles', 5000);
        const uris = await vscode.workspace.findFiles(new vscode.RelativePattern(folder, GLOB), `{${exclude}}`, max);
        const decoder = new TextDecoder();
        // Read files in parallel batches – much faster than one by one on large repos.
        const files = [];
        for (let i = 0; i < uris.length; i += 64) {
            const batch = await Promise.all(uris.slice(i, i + 64).map(async (u) => {
                const bytes = await vscode.workspace.fs.readFile(u);
                if (bytes.byteLength > 1_000_000)
                    return undefined; // skip generated/minified files
                return { path: vscode.workspace.asRelativePath(u, false).replace(/\\/g, '/'), text: decoder.decode(bytes) };
            }));
            files.push(...batch.filter(Boolean));
        }
        return (0, graph_1.analyze)(files, { includeExternal: cfg.get('showExternalPackages', false), ignoreTypeOnly: cfg.get('ignoreTypeOnlyImports', true) });
    };
    running = (async () => {
        try {
            const a = showProgress
                ? await vscode.window.withProgress({ location: vscode.ProgressLocation.Window, title: 'DepGraph: analysing imports…' }, work)
                : await work();
            latest = a;
            updateStatus(a);
            publishDiagnostics(a);
            panel_1.GraphPanel.current?.update(a);
            return a;
        }
        catch (err) {
            vscode.window.showErrorMessage(`DepGraph failed: ${err.message}`);
            return undefined;
        }
        finally {
            running = undefined;
        }
    })();
    return running;
}
function updateStatus(a) {
    status.text = a.stats.cycles ? `$(warning) ${a.stats.cycles} import cycle${a.stats.cycles > 1 ? 's' : ''}` : `$(type-hierarchy) ${a.stats.files} files`;
    status.backgroundColor = a.stats.cycles ? new vscode.ThemeColor('statusBarItem.warningBackground') : undefined;
    status.show();
}
/** Put a warning on every import line that participates in a cycle – shows up in the Problems panel. */
function publishDiagnostics(a) {
    diagnostics.clear();
    if (!root || !vscode.workspace.getConfiguration('depgraph').get('reportCycles', true))
        return;
    const byFile = new Map();
    a.cycles.forEach((c, i) => {
        for (const e of c.edges) {
            const range = new vscode.Range(e.line - 1, 0, e.line - 1, 200);
            const d = new vscode.Diagnostic(range, `Circular import: ${e.from} → ${e.to} (cycle #${i + 1}: ${c.files.length} files – ${c.files.map((f) => f.split('/').pop()).join(' ↔ ')})`, vscode.DiagnosticSeverity.Warning);
            d.source = 'DepGraph';
            d.code = 'circular-import';
            const list = byFile.get(e.from) ?? [];
            list.push(d);
            byFile.set(e.from, list);
        }
    });
    for (const [file, list] of byFile)
        diagnostics.set(vscode.Uri.joinPath(root, file), list);
}
//# sourceMappingURL=extension.js.map